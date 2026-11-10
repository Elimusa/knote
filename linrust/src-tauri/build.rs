fn main() {
    println!("cargo:rustc-check-cfg=cfg(sem_model)");
    println!("cargo:rerun-if-changed=assets");
    let manifest = std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR");
    let onnx = std::path::Path::new(&manifest).join("assets/bge-small-zh-v1.5-int8.onnx");
    if let Ok(meta) = std::fs::metadata(&onnx) {
        if meta.len() > 1024 * 1024 {
            println!("cargo:rustc-cfg=sem_model");
        }
    }
    tauri_build::build()
}
