use std::collections::HashMap;
use std::io::Cursor;
use std::sync::{Mutex, OnceLock};

use crate::error::AppError;

pub const SEM_MODEL_VER: &str = "bge-small-zh-v1.5-int8-v1";

const VOCAB_SRC: &str = include_str!("../../assets/bge-vocab.txt");

#[cfg(sem_model)]
static ONNX_BYTES: &[u8] = include_bytes!("../../assets/bge-small-zh-v1.5-int8.onnx");

const CLS: &str = "[CLS]";
const SEP: &str = "[SEP]";
const UNK: &str = "[UNK]";
const PAD: &str = "[PAD]";
const MAX_TOKENS: usize = 512;
const MAX_CHARS: usize = 800;

struct VocabIds {
    map: HashMap<String, u32>,
    cls: u32,
    sep: u32,
    unk: u32,
    pad: u32,
}

fn vocab_ids() -> &'static VocabIds {
    static V: OnceLock<VocabIds> = OnceLock::new();
    V.get_or_init(|| {
        let mut map: HashMap<String, u32> = HashMap::with_capacity(30000);
        for (i, line) in VOCAB_SRC.lines().enumerate() {
            map.insert(line.to_string(), i as u32);
        }
        let fallback = map.len() as u32;
        let id = |s: &str| map.get(s).copied().unwrap_or(fallback);
        let cls = id(CLS);
        let sep = id(SEP);
        let unk = id(UNK);
        let pad = id(PAD);
        VocabIds { map, cls, sep, unk, pad }
    })
}

fn is_cjk(ch: char) -> bool {
    matches!(ch as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0x20000..=0x2A6DF
        | 0x2A700..=0x2B73F | 0x2B740..=0x2B81F | 0x2B920..=0x2CEAF
        | 0xF900..=0xFAFF | 0x2F800..=0x2FA1F)
}

fn is_punct_like(ch: char) -> bool {
    ch.is_ascii_punctuation()
        || matches!(ch,
            '，' | '。' | '！' | '？' | '；' | '：' | '、' | '（' | '）' | '《' | '》'
            | '「' | '」' | '『' | '』' | '【' | '】' | '…' | '—' | '·' | '“' | '”'
            | '‘' | '’' | '\u{3000}')
}

fn basic_pieces(text: &str) -> Vec<String> {
    let mut buf = String::with_capacity(text.len() + 16);
    for ch in text.chars() {
        let lower = ch.to_lowercase().next().unwrap_or(ch);
        if is_cjk(ch) || is_punct_like(ch) {
            buf.push(' ');
            buf.push(lower);
            buf.push(' ');
        } else if lower.is_whitespace() {
            buf.push(' ');
        } else {
            buf.push(lower);
        }
    }
    buf.split_whitespace().map(String::from).collect()
}

fn wordpiece_word(vocab: &HashMap<String, u32>, unk: u32, word: &str) -> Vec<u32> {
    let chars: Vec<char> = word.chars().collect();
    let mut ids = Vec::with_capacity(chars.len());
    let mut start = 0usize;
    while start < chars.len() {
        let mut end = chars.len();
        let mut hit = None;
        while start < end {
            let sub: String = chars[start..end].iter().collect();
            let key = if start > 0 { format!("##{sub}") } else { sub };
            if let Some(id) = vocab.get(&key) {
                hit = Some(*id);
                break;
            }
            end -= 1;
        }
        match hit {
            Some(id) => {
                ids.push(id);
                start = end;
            }
            None => {
                ids.push(unk);
                break;
            }
        }
    }
    ids
}

pub fn encode(text: &str) -> (Vec<i64>, Vec<i64>) {
    let v = vocab_ids();
    let mut ids: Vec<i64> = vec![v.cls as i64];
    for piece in basic_pieces(text) {
        ids.extend(wordpiece_word(&v.map, v.unk, &piece).into_iter().map(|x| x as i64));
        if ids.len() > MAX_TOKENS - 1 {
            break;
        }
    }
    ids.truncate(MAX_TOKENS - 1);
    ids.push(v.sep as i64);
    let mut mask = vec![1i64; ids.len()];
    ids.resize(MAX_TOKENS, v.pad as i64);
    mask.resize(MAX_TOKENS, 0);
    (ids, mask)
}

#[cfg(sem_model)]
type SemModel = tract_onnx::prelude::TypedSimplePlan<tract_onnx::prelude::TypedModel>;

#[cfg(sem_model)]
fn model_slot() -> &'static Mutex<Option<SemModel>> {
    static M: OnceLock<Mutex<Option<SemModel>>> = OnceLock::new();
    M.get_or_init(|| Mutex::new(None))
}

pub fn available() -> bool {
    #[cfg(sem_model)]
    {
        true
    }
    #[cfg(not(sem_model))]
    {
        false
    }
}

#[cfg(sem_model)]
fn load_model() -> Result<SemModel, AppError> {
    use tract_onnx::prelude::*;
    let mut model = tract_onnx::onnx()
        .model_for_read(&mut Cursor::new(ONNX_BYTES))
        .map_err(|e| AppError::new("SEM_MODEL_LOAD_FAILED", format!("onnx 解析失败: {e}")))?;
    let bs = model.symbols.sym("batch_size");
    let seq = model.symbols.sym("sequence_length");
    let fact = InferenceFact::dt_shape(
        DatumType::I64,
        tvec![TDim::from(bs.clone()), TDim::from(seq.clone())],
    );
    for i in 0..model.inputs.len() {
        model = model
            .with_input_fact(i, fact.clone())
            .map_err(|e| AppError::new("SEM_MODEL_LOAD_FAILED", format!("输入形状绑定失败: {e}")))?;
    }
    let typed = model
        .into_typed()
        .map_err(|e| AppError::new("SEM_MODEL_LOAD_FAILED", format!("类型推断失败: {e}")))?;
    let values = SymbolValues::default().with(&bs, 1).with(&seq, MAX_TOKENS as i64);
    let typed = typed
        .concretize_dims(&values)
        .map_err(|e| AppError::new("SEM_MODEL_LOAD_FAILED", format!("符号具体化失败: {e}")))?;
    let runnable = typed
        .into_optimized()
        .map_err(|e| AppError::new("SEM_MODEL_LOAD_FAILED", format!("图优化失败: {e}")))?
        .into_runnable()
        .map_err(|e| AppError::new("SEM_MODEL_LOAD_FAILED", format!("计划编译失败: {e}")))?;
    Ok(runnable)
}

pub fn embed(text: &str) -> Result<Vec<f32>, AppError> {
    #[cfg(not(sem_model))]
    {
        let _ = text;
        Err(AppError::new("SEM_MODEL_LOAD_FAILED", "模型未随包"))
    }
    #[cfg(sem_model)]
    {
        use tract_onnx::prelude::*;
        let mut slot = model_slot().lock().map_err(|_| {
            AppError::new("SEM_MODEL_LOAD_FAILED", "模型槽被毒化")
        })?;
        if slot.is_none() {
            *slot = Some(load_model()?);
        }
        let runnable = slot.as_ref().expect("模型已加载");

        let text = if text.chars().count() > MAX_CHARS {
            text.chars().take(MAX_CHARS).collect::<String>()
        } else {
            text.to_string()
        };
        let (ids, mask) = encode(&text);
        let input_ids = tract_ndarray::Array2::from_shape_fn((1, MAX_TOKENS), |(_, j)| ids[j]);
        let attn = tract_ndarray::Array2::from_shape_fn((1, MAX_TOKENS), |(_, j)| mask[j]);

        let names: Vec<String> = {
            let model = runnable.model();
            model
                .inputs
                .iter()
                .map(|o| model.node(o.node).name.clone())
                .collect()
        };
        let mut inputs = TVec::new();
        for name in names {
            let tv = if name.contains("input_ids") {
                input_ids.clone().into_tvalue()
            } else if name.contains("attention_mask") {
                attn.clone().into_tvalue()
            } else {
                tract_ndarray::Array2::<i64>::zeros((1, MAX_TOKENS)).into_tvalue()
            };
            inputs.push(tv);
        }
        let outputs = runnable
            .run(inputs)
            .map_err(|e| AppError::new("SEM_EMBED_FAILED", format!("推理失败: {e}")))?;
        let view = outputs[0]
            .to_array_view::<f32>()
            .map_err(|e| AppError::new("SEM_EMBED_FAILED", format!("输出类型异常: {e}")))?;
        let cls_row: Vec<f32> = (0..384)
            .map(|d| view[[0usize, 0, d]])
            .collect();
        Ok(l2_normalize(cls_row))
    }
}

pub fn embed_doc(title: &str, body: &str) -> Result<Vec<f32>, AppError> {
    let title = title.trim();
    if title.is_empty() {
        embed(body)
    } else {
        embed(&format!("{title}\n{body}"))
    }
}

pub fn l2_normalize(mut v: Vec<f32>) -> Vec<f32> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 1e-12 {
        for x in v.iter_mut() {
            *x /= norm;
        }
    }
    v
}

pub fn cosine(a: &[f32], b: &[f32]) -> f32 {
    let dot: f32 = a.iter().zip(b).map(|(x, y)| x * y).sum();
    let na = a.iter().map(|x| x * x).sum::<f32>().sqrt();
    let nb = b.iter().map(|x| x * x).sum::<f32>().sqrt();
    if na > 1e-12 && nb > 1e-12 {
        dot / (na * nb)
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vocab_has_specials() {
        let v = vocab_ids();
        assert_eq!(v.cls, 101);
        assert_eq!(v.sep, 102);
        assert_eq!(v.unk, 100);
        assert_eq!(v.pad, 0);
        assert!(v.map.len() > 20000);
    }

    #[test]
    fn encode_shape_and_specials() {
        let (ids, mask) = encode("你好，world");
        assert_eq!(ids.len(), MAX_TOKENS);
        assert_eq!(mask.len(), MAX_TOKENS);
        assert_eq!(ids[0], 101);
        let sep_pos = mask.iter().position(|m| *m == 0).unwrap();
        assert_eq!(ids[sep_pos - 1], 102);
        assert_eq!(ids[MAX_TOKENS - 1], 0);
        assert_eq!(mask[MAX_TOKENS - 1], 0);
        assert!(mask[..sep_pos].iter().all(|m| *m == 1));
    }

    #[test]
    fn oov_becomes_single_unk() {
        let v = vocab_ids();
        let ids = wordpiece_word(&v.map, v.unk, "🦀🦀");
        assert_eq!(ids, vec![v.unk]);
    }

    #[test]
    fn cjk_is_per_char() {
        let (ids, mask) = encode("日");
        let v = vocab_ids();
        assert_eq!(mask[1], 1);
        assert_eq!(ids[1] as usize, v.map["日"] as usize);
    }

    #[test]
    fn truncation_at_510() {
        let long = "测".repeat(2000);
        let (ids, mask) = encode(&long);
        let valid = mask.iter().filter(|m| **m == 1).count();
        assert_eq!(valid, MAX_TOKENS);
        assert_eq!(ids[0], 101);
        assert_eq!(ids[MAX_TOKENS - 1], 102);
    }

    #[test]
    fn cosine_unit() {
        let a = l2_normalize(vec![1.0, 0.0, 0.0]);
        let b = l2_normalize(vec![0.0, 1.0, 0.0]);
        let c = l2_normalize(vec![1.0, 0.0, 0.0]);
        assert!((cosine(&a, &c) - 1.0).abs() < 1e-6);
        assert!(cosine(&a, &b).abs() < 1e-6);
        assert_eq!(cosine(&a, &[0.0, 0.0]), 0.0);
    }

    #[cfg(sem_model)]
    #[test]
    fn golden_semantic_similarity() {
        let a = embed_doc("如何入门 Rust", "先装工具链，再读官方书，写小项目练手。").unwrap();
        let b = embed_doc("怎样学习 Rust 编程", "从 cargo 与所有权概念开始，逐步做练习。").unwrap();
        let c = embed_doc("红烧肉的做法", "五花肉焯水，加冰糖炒糖色，小火炖一小时。").unwrap();
        let ab = cosine(&a, &b);
        let ac = cosine(&a, &c);
        assert!(
            ab > ac + 0.05,
            "同义对相似度应显著高于无关对: ab={ab:.3} ac={ac:.3}"
        );
        let a2 = embed_doc("如何入门 Rust", "先装工具链，再读官方书，写小项目练手。").unwrap();
        assert_eq!(a, a2);
    }
}
