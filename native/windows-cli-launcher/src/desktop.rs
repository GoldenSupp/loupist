//! The desktop has no server-config or PATH-based dispatch mode.

use std::env;
use std::path::Path;
use std::process::{exit, Command};

#[cfg(windows)]
mod administrator_status;

fn main() {
    #[cfg(windows)]
    administrator_status::run_if_requested();

    if option_env!("LOUPIST_COMPILED_DESKTOP_CLI") != Some("1") {
        fail("Loupist native launch is unavailable pending isolation checks");
    }
    let launcher = env::current_exe().unwrap_or_else(|error| fail(&error.to_string()));
    let Some(app) = launcher.ancestors().nth(3) else {
        fail("Invalid Loupist launcher location");
    };
    let expected = Path::new("resources").join("bin").join("loupist.exe");
    if !launcher.is_absolute() || !launcher.ends_with(expected) {
        fail("Invalid Loupist launcher location");
    }
    let electron = app.join("Loupist.exe");
    let cli = app
        .join("resources")
        .join("app.asar.unpacked")
        .join("out")
        .join("cli")
        .join("index.js");
    if !electron.is_file() || !cli.is_file() {
        fail("Missing packaged Loupist runtime or CLI");
    }

    // Inherit PATH/Path verbatim while pinning command and runtime to this desktop.
    for key in [
        "ORCA_ENVIRONMENT",
        "ORCA_PAIRING_CODE",
        "ORCA_REMOTE_PAIRING",
        "ORCA_CLI_HANDOFF",
        "ORCA_DEV_CLI_INVOCATION",
        "ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT",
        "ORCA_OPEN_COMMAND",
        "ORCA_CLI_ELECTRON_EXECUTABLE",
        "LOUPIST_OPEN_COMMAND",
        "LOUPIST_CLI_ELECTRON_EXECUTABLE",
        "NODE_PATH",
        "NODE_COMPILE_CACHE",
    ] {
        env::remove_var(key);
    }
    for (source, target) in [
        ("NODE_OPTIONS", "ORCA_NODE_OPTIONS"),
        (
            "NODE_REPL_EXTERNAL_MODULE",
            "ORCA_NODE_REPL_EXTERNAL_MODULE",
        ),
    ] {
        if let Some(value) = env::var_os(source) {
            env::set_var(target, value);
            env::remove_var(source);
        } else {
            env::remove_var(target);
        }
    }
    env::set_var("ELECTRON_RUN_AS_NODE", "1");
    env::set_var("ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER", "1");
    env::set_var("ORCA_CLI_COMMAND", &launcher);
    env::set_var("LOUPIST_CLI_COMMAND", &launcher);
    env::set_var("ORCA_APP_EXECUTABLE", &electron);

    match Command::new(&electron)
        .arg(cli)
        .args(env::args_os().skip(1))
        .status()
    {
        Ok(status) => exit(status.code().unwrap_or(1)),
        Err(error) => fail(&format!("Unable to start the Loupist CLI: {error}")),
    }
}

fn fail(message: &str) -> ! {
    eprintln!("{message}");
    exit(1)
}
