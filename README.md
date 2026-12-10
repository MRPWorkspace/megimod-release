# MegiMod & Modpack Distribution

Public modpack and custom mod distribution repository for **MegiClient** (Fabric 1.20.1).

## Repository Layout

| Path | Purpose | Launcher Endpoint |
| :--- | :--- | :--- |
| `modlist.json` | Modrinth mod list (`[{ "name", "code" }]`, no hash needed) | `https://raw.githubusercontent.com/MRPWorkspace/megimod-release/main/modlist.json` |
| `mods/*.jar` | Custom mods (e.g. `MegiMod-1.1.0.jar`, drop any `.jar` here) | Auto-indexed into `mods-index.json` on push (with GitHub Contents API fallback) |
| `mods-index.json` | Auto-generated index of `mods/*.jar` | `https://raw.githubusercontent.com/MRPWorkspace/megimod-release/main/mods-index.json` |
| `LICENSE.md` | Open-source license list rendered in MegiClient | `https://raw.githubusercontent.com/MRPWorkspace/megimod-release/main/LICENSE.md` |

## Updating Mods

1. **Modrinth mods**: Edit `modlist.json` (or use the Megi Modpack Builder web tool to pick Fabric 1.20.1 versions and copy/commit `modlist.json`).
2. **Custom mods**: Upload, replace, or delete `.jar` files in `mods/` on GitHub. The `Sync Custom Mods Index` workflow automatically updates `mods-index.json`, and every MegiClient installs all `.jar` files in `mods/` on next launch.

## Server Protocol: `megi:player_tags` (S2C)

MegiMod v1.1.0+ renders structured 2-line overhead tags (`[id] [occupation] ● 출근/○ 퇴근 [CH <radio>]` above the player's clean username) and an optional top-left HUD duty indicator.

- **Backward compatibility**: If no `megi:player_tags` entry exists for a player, MegiMod parses legacy `styled-nicknames` display names (`§a[ <id> ] §<color>[ <occupation> ] §r<name>` plus optional `[출근]`/`[퇴근]`/`[CH <ch>]`).
- **Channel**: `megi:player_tags` (S2C UTF-8 string via `PacketByteBuf.writeString`, max 262,144 chars).

### Payloads

- **Snapshot** (on join):
  ```json
  {
    "action": "snapshot",
    "players": [
      {
        "uuid": "11111111-1111-1111-1111-111111111111",
        "uniqueId": 12,
        "occupation": "경찰",
        "color": "9",
        "duty": "on",
        "radioChannel": "1"
      }
    ]
  }
  ```
- **Upsert** (join or 출근/퇴근/radio change):
  ```json
  {
    "action": "upsert",
    "player": {
      "uuid": "11111111-1111-1111-1111-111111111111",
      "uniqueId": 12,
      "occupation": "경찰",
      "color": "#5555FF",
      "duty": "off",
      "radioChannel": null
    }
  }
  ```
- **Remove** (disconnect):
  ```json
  { "action": "remove", "uuid": "11111111-1111-1111-1111-111111111111" }
  ```

`color` accepts Minecraft legacy color codes (`0`-`f`, optional `§`) or `#RRGGBB`. `duty` accepts `"on"`/`"출근"`, `"off"`/`"퇴근"`, or `"none"`.
