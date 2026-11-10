#[derive(Clone, Debug)]
pub struct SseEvent {
    pub event: Option<String>,
    pub data: String,
}

#[derive(Default)]
pub struct SseBuffer {
    pending: Vec<u8>,
    event: Option<String>,
    data_lines: Vec<String>,
}

impl SseBuffer {
    pub fn feed(&mut self, chunk: &[u8]) -> Vec<SseEvent> {
        self.pending.extend_from_slice(chunk);
        let mut out = Vec::new();
        while let Some(pos) = self.pending.iter().position(|b| *b == b'\n') {
            let mut line: Vec<u8> = self.pending.drain(..=pos).collect();
            line.pop();
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            let text = String::from_utf8_lossy(&line).into_owned();
            if let Some(ev) = self.line(&text) {
                out.push(ev);
            }
        }
        out
    }

    pub fn end(&mut self) -> Vec<SseEvent> {
        let mut out = Vec::new();
        if !self.pending.is_empty() {
            let line = std::mem::take(&mut self.pending);
            let text = String::from_utf8_lossy(&line).into_owned();
            if let Some(ev) = self.line(&text) {
                out.push(ev);
            }
        }
        if let Some(ev) = self.dispatch() {
            out.push(ev);
        }
        out
    }

    fn line(&mut self, line: &str) -> Option<SseEvent> {
        if line.is_empty() {
            return self.dispatch();
        }
        if line.starts_with(':') {
            return None;
        }
        let (field, mut value) = match line.find(':') {
            None => (line, String::new()),
            Some(i) => (&line[..i], line[i + 1..].to_string()),
        };
        if value.starts_with(' ') {
            value.remove(0);
        }
        match field {
            "event" => self.event = Some(value),
            "data" => self.data_lines.push(value),
            _ => {}
        }
        None
    }

    fn dispatch(&mut self) -> Option<SseEvent> {
        if self.data_lines.is_empty() && self.event.is_none() {
            return None;
        }
        let data = self.data_lines.join("\n");
        let event = self.event.take();
        self.data_lines.clear();
        if data.is_empty() && event.is_none() {
            return None;
        }
        Some(SseEvent { event, data })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_multiline_data_and_event() {
        let mut s = SseBuffer::default();
        let out = s.feed(b"event: response.output_text.delta\ndata: {\"delta\":");
        assert!(out.is_empty());
        let out = s.feed(b"\"hi\"}\ndata: {\"delta\":\"ok\"}\n\n");
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].event.as_deref(), Some("response.output_text.delta"));
        assert_eq!(out[0].data, "{\"delta\":\"hi\"}\n{\"delta\":\"ok\"}");
    }

    #[test]
    fn does_not_break_multibyte_characters_across_chunks() {
        let mut s = SseBuffer::default();
        let bytes = "data: 会议纪要\n\n".as_bytes();
        let cut = bytes.iter().position(|b| *b == b'\x9a').unwrap();
        let mut out = s.feed(&bytes[..cut]);
        out.extend(s.feed(&bytes[cut..]));
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].data, "会议纪要");
    }

    #[test]
    fn comment_and_done() {
        let mut s = SseBuffer::default();
        let mut out = s.feed(b": ping\n\ndata: [DONE]\n\n");
        out.extend(s.end());
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].data, "[DONE]");
    }
}
