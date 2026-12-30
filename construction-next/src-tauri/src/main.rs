#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// The desktop shell is the same library the phone links; only this thin binary is desktop's own.
fn main() {
    bonyaad_construction_lib::run();
}
