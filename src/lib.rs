use std::path::PathBuf;
use zed_extension_api::{node_binary_path, Command, Extension, LanguageServerId, Result, Worktree};

const EXTENSION_ROOT: &str = env!("CARGO_MANIFEST_DIR");

struct MjmlExtension;

impl Extension for MjmlExtension {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        _language_server_id: &LanguageServerId,
        worktree: &Worktree,
    ) -> Result<Command> {
        let node = node_binary_path()?;
        let extension_root = std::env::var("ZED_EXTENSION_ROOT")
            .or_else(|_| std::env::var("ZED_EXTENSION_DIR"))
            .unwrap_or_else(|_| EXTENSION_ROOT.to_string());
        let server_path = PathBuf::from(extension_root)
            .join("server")
            .join("index.js");

        Ok(Command {
            command: node,
            args: vec![
                server_path.to_string_lossy().to_string(),
                "--stdio".to_string(),
            ],
            env: worktree.shell_env(),
        })
    }
}
zed_extension_api::register_extension!(MjmlExtension);
