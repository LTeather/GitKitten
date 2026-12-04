#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    if !gitkitten_lib::run_askpass() {
        gitkitten_lib::run()
    }
}
