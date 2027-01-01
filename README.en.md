# YBUMCL · Yanbian University Minecraft Launcher

[Download for Windows](https://github.com/reqinme/YBUMCL/releases/latest) · [Report a problem](https://github.com/reqinme/YBUMCL/issues) · [简体中文](README.md)

The gate on the home screen is the entrance to Yanbian University, built block by block in Minecraft.

YBUMCL is a portable launcher for Minecraft: Java Edition on Windows. It runs from a single `.exe`. If you already have a Minecraft installation, you can point YBUMCL at your existing `.minecraft` folder.

| [Classic](.github/images/classic.png) | [Orbit](.github/images/orbit.png) |
| :---: | :---: |
| ![Classic home screen with the version picker and launch button in the bottom right](.github/images/classic.png) | ![Orbit home screen with the instance and account inside the circle](.github/images/orbit.png) |

Both screenshots show the same setup for our example club server. Switch layouts under **设置 → 外观** (Settings → Appearance). In Orbit, scroll on the left to browse pages and on the right to browse sections. Drag the YBUMCL lettering at the top of the circle to move the window.

## First launch

Download `YBUMCL-<version>.exe` from [Releases](https://github.com/reqinme/YBUMCL/releases/latest) and give it a folder of its own. If you run it from Downloads, that's where your settings and game files will end up by default.

- **Already playing Minecraft?** Open **版本** (Versions) and look for your game folder. If it's missing, click **添加文件夹** (Add folder). Pick the folder that contains `versions`.
- **Starting fresh?** Open **下载** (Downloads) and pick a Minecraft version. For a modded server, ask the host which game version and mod loader to use, or get a copy of the server's modpack.

Choose an account under **账户** (Accounts), then go home and click **启动游戏** (Launch). YBUMCL supports Microsoft accounts, offline profiles and third-party authentication servers. Check which login method your server accepts.

You'll need 64-bit Windows 10 or 11 and WebView2. YBUMCL looks for Java on your computer. If it misses the one you need, select `java.exe` under **设置 → 游戏 → 默认 Java** (Settings → Game → Default Java).

## Playing with friends

**Keep two mod lists for the same Minecraft version.** Give your server and single-player setups separate names and use an isolated game directory for each. That way you can try a mod in your own world without changing what you use to join the server. Click the version name on the home screen to switch between them.

**Check what a mod needs.** Search Modrinth or CurseForge under Downloads and choose the instance you want to install into. The **模组与前置** panel lists required and optional dependencies. Select one to choose a particular release.

**Send your setup to a friend.** Open **导出** (Export) in the instance details and choose which files to share. If your friend already has a launcher that reads Modrinth packs, uncheck **把启动器一起打进去** to export a standalone `.mrpack`. Leave it checked to get a `.zip` containing the pack and `YBUMCL.exe`.

## Updating or moving to another PC

Close the launcher and put the new executable in the same folder as the old one. By default, the adjacent `YBUMCL` folder holds your settings, accounts and logs. The game lives in `.minecraft`. Take both folders with you when you move. Copy any game directories you added elsewhere separately.

If the game crashes, open **日志 → 游戏日志** (Logs → Game logs) and select the instance you just launched. When [filing an issue](https://github.com/reqinme/YBUMCL/issues), include the launcher version, Minecraft version, mod loader and what you did just before the crash. Remove personal information from logs before posting.

## Credits

The download manager, instance layout and interface draw on ideas from [PCL2](https://github.com/Meloong-Git/PCL), [PCL-CE](https://github.com/PCL-Community/PCL-CE), [HMCL](https://github.com/HMCL-dev/HMCL) and [SJMCL](https://github.com/UNIkeEN/SJMCL). Thanks to their developers and to everyone who keeps [BMCLAPI](https://bmclapi2.bangbang93.com/) and its mirrors running.

[Yanbian University Minecraft Club](https://ybumua.homes/) · [GPL-3.0-or-later](LICENSE)
