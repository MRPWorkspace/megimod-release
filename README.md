# MegiMod Releases

Public release distribution repository for **MegiMod** (Fabric 1.20.1), consumed automatically by **MegiClient**.

## Launcher Endpoints

```text
https://github.com/MRPWorkspace/megimod-release/releases/latest/download/manifest.json
https://github.com/MRPWorkspace/megimod-release/releases/latest/download/LICENSE.md
```

### `manifest.json` Schema (v1)

```json
{
  "schema_version": 1,
  "release_version": "1.1.0",
  "minecraft_version": "1.20.1",
  "loader": "fabric",
  "min_loader_version": "0.14.23",
  "license_url": "https://github.com/MRPWorkspace/megimod-release/releases/latest/download/LICENSE.md",
  "mods": [
    {
      "id": "megimod",
      "version": "1.1.0",
      "filename": "MegiMod-1.1.0.jar",
      "sha256": "<64-hex>",
      "size": 6396235,
      "url": "https://github.com/MRPWorkspace/megimod-release/releases/download/v1.1.0/MegiMod-1.1.0.jar",
      "required": true,
      "replaces_patterns": ["MegiMod-*.jar", "megimod-*.jar"]
    }
  ]
}
```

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
