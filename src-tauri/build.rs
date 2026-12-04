fn main() {
    println!("cargo:rerun-if-env-changed=GITKITTEN_GITHUB_CLIENT_ID");
    tauri_build::build()
}
