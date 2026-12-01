{
  description = "bear-bot for Discord and Fluxer";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/e713fda5ec9fad59317d86214b1ee646a11896ea";

  outputs =
    { nixpkgs, ... }:
    let
      eachSystem = nixpkgs.lib.genAttrs [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
    in
    {
      devShells = eachSystem (system: {
        default = nixpkgs.legacyPackages.${system}.mkShell {
          packages = [ nixpkgs.legacyPackages.${system}.bun ];
        };
      });

      packages = eachSystem (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          dependencies = pkgs.runCommand "bear-bot-node-modules" {
            nativeBuildInputs = [ pkgs.bun ];
            SSL_CERT_FILE = "${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt";
            outputHashMode = "recursive";
            # Update when the production dependencies in bun.lock change.
            outputHash = "sha256-DYc1PveEx1x/0z7Z+VTdOp2Z5rhkWl7B1wFuPVc8u+k=";
          } ''
            export HOME="$TMPDIR"
            cp ${./package.json} package.json
            cp ${./bun.lock} bun.lock
            # Runtime dependencies are JavaScript; select the same tree on all systems.
            bun install --frozen-lockfile --production --ignore-scripts --backend copyfile --os linux --cpu x64
            cp -R node_modules "$out"
          '';
          bear-bot = pkgs.runCommand "bear-bot" {
            nativeBuildInputs = [ pkgs.makeWrapper ];
            meta.mainProgram = "bear-bot";
          } ''
            mkdir -p "$out/lib/bear-bot" "$out/bin"
            cp -R ${./src} "$out/lib/bear-bot/src"
            # Bun resolves nested imports relative to the real node_modules path.
            cp -R ${dependencies} "$out/lib/bear-bot/node_modules"
            makeWrapper ${pkgs.lib.getExe pkgs.bun} "$out/bin/bear-bot" \
              --add-flags "$out/lib/bear-bot/src/index.ts"
          '';
        in
        {
          inherit bear-bot;
          default = bear-bot;
        }
      );

      formatter = eachSystem (system: nixpkgs.legacyPackages.${system}.nixfmt);
    };
}
