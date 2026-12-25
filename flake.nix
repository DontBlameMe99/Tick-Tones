{
  description = "TypeScript dev environment";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = {
    nixpkgs,
    flake-utils,
    ...
  }:
    flake-utils.lib.eachDefaultSystem (system: let
      pkgs = import nixpkgs {inherit system;};

      inherit (pkgs) bun;
      node = pkgs.nodejs;
    in {
      formatter = pkgs.alejandra;

      checks = {
        typecheck =
          pkgs.runCommand "tsc-check" {
            buildInputs = [bun pkgs.typescript];
          } ''
            cd ${./.}
            bun install --frozen-lockfile
            tsc --noEmit
            touch $out
          '';

        test =
          pkgs.runCommand "bun-test" {
            buildInputs = [bun];
          } ''
            cd ${./.}
            bun install --frozen-lockfile
            bun test
            touch $out
          '';
      };

      devShells.default = pkgs.mkShell {
        packages = [
          bun
          node
          pkgs.typescript
          pkgs.biome
        ];

        NODE_ENV = "development";
      };

      apps.default = {
        type = "app";
        program = "${pkgs.writeShellScriptBin "app" ''
          exec ${pkgs.bun}/bin/bun run ${./main.ts}
        ''}/bin/app";
      };
    });
}
