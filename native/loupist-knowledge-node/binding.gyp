{
  "targets": [
    {
      "target_name": "knowledge",
      "sources": ["addon.c"],
      "msvs_settings": {
        "VCCLCompilerTool": { "AdditionalOptions": ["/std:c11"] }
      },
      "libraries": [
        "<(module_root_dir)/release/loupist_knowledge_node.lib",
        "advapi32.lib", "bcrypt.lib", "dbghelp.lib", "ntdll.lib",
        "ole32.lib", "userenv.lib", "ws2_32.lib", "synchronization.lib"
      ]
    }
  ]
}
