// Vibe Study desktop: a native window (Rust + the system WebView) around the web app.
// Replaces the old Electron build: a few MB instead of ~100 MB, and it starts faster.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("failed to start Vibe Study");
}
