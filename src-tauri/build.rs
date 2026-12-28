fn main() {
    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        let out = std::env::var("OUT_DIR").unwrap();
        let arch = match std::env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
            "aarch64" => "arm64",
            "x86_64" => "x86_64",
            _ => panic!("Unsupported Mac architecture"),
        };
        println!("cargo:rerun-if-changed=src/capture.m");
        let object = format!("{out}/capture.o");
        assert!(Command::new("clang")
            .args(["-arch", arch, "-fobjc-arc", "-c", "src/capture.m", "-o", &object])
            .status().unwrap().success());
        assert!(Command::new("ar").args(["rcs", &format!("{out}/libcapture.a"), &object])
            .status().unwrap().success());
        println!("cargo:rustc-link-search=native={out}");
        println!("cargo:rustc-link-lib=static=capture");
        // `@available` calls into clang's own runtime, which rustc leaves out of the link.
        let runtime = Command::new("clang").arg("-print-resource-dir").output().unwrap();
        println!("cargo:rustc-link-search=native={}/lib/darwin", String::from_utf8(runtime.stdout).unwrap().trim());
        println!("cargo:rustc-link-lib=static=clang_rt.osx");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=ApplicationServices");
    }
    tauri_build::build()
}
