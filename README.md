# YBUMCL · 延边大学《我的世界》启动器

[下载 Windows 版](https://github.com/reqinme/YBUMCL/releases/latest) · [反馈问题](https://github.com/reqinme/YBUMCL/issues) · [English](README.en.md)

打开 YBUMCL，迎面就是用方块搭起来的延边大学校门。

YBUMCL 是一款 Windows 上的 Minecraft Java 版启动器，免安装。如果你是从别的启动器换过来的，原来的 `.minecraft` 可以接着用。

| [经典模式](.github/images/classic.png) | [环形模式](.github/images/orbit.png) |
| :---: | :---: |
| ![经典模式，右下角可以切换版本和启动游戏](.github/images/classic.png) | ![环形模式，圆盘里可以切换版本和账户](.github/images/orbit.png) |

图里的「社团生存服」是用来演示的。在 **设置 → 外观** 里选「环形模式」，就能切到右边的界面。把鼠标放在左侧菜单上滚动，找到想去的页面后点一下。右侧的分类菜单用法也一样。拖住圆盘上方的 YBUMCL 字样就能移动窗口。

## 第一次打开

去 [Releases](https://github.com/reqinme/YBUMCL/releases/latest) 下载 `YBUMCL-版本号.exe`，单独建个文件夹放它。启动器默认把配置和游戏放在自己旁边，所以最好先把它挪出「下载」文件夹。

- **已经装过游戏**，打开「版本」，看看左边有没有你在用的游戏目录。没找到就点「添加文件夹」，选包含 `versions` 的那一层。
- **从头开始玩**，打开「下载」选 Minecraft 版本。玩原版直接装就行。要进模组服，先问一下服主用的是哪个游戏版本和加载器，或者直接拿服里的整合包。

接着去「账户」登录，回到主页点「启动游戏」。可以用微软账户、离线账户，也可以添加第三方登录服务器。进服时按服务器的要求选。

启动器支持 64 位 Windows 10 和 11，需要 WebView2。游戏用的 Java 会自动查找。找不到合适的版本时，可以在 **设置 → 游戏 → 默认 Java** 里手动选 `java.exe`。

## 和朋友一起玩

**同一个版本，想装两套模组？** 可以把两份游戏分别取名叫「社团生存服」和「单人生存」，都用独立目录。这样给单人存档加模组时，就不会动到进服用的那一份。下次点主页上的版本名就能切换。

**下载模组时，顺手看看它还缺什么。** 在「下载」里搜 Modrinth 或 CurseForge，选好要装到哪一份游戏里。「模组与前置」会列出必需和可选的前置，点开其中一项就能选它的版本。

**想把这套配置发给朋友？** 进入版本详情的「导出」，勾好要分享的文件。朋友已经有支持 Modrinth 整合包的启动器，就取消勾选「把启动器一起打进去」，直接分享 `.mrpack`。勾上这一项，导出的 `.zip` 里会多一份 `YBUMCL.exe`。

## 更新和搬家

更新时先退出启动器，把新版 `.exe` 放回原来的文件夹。默认情况下，旁边的 `YBUMCL` 存放设置、账户和日志，`.minecraft` 存放游戏。换电脑时记得把这两个文件夹一起带走。自己另外添加的游戏目录需要单独复制。

如果游戏闪退了，先到 **日志 → 游戏日志** 选中刚才启动的那一份游戏。来 [Issues](https://github.com/reqinme/YBUMCL/issues) 反馈时，请写上启动器版本、游戏版本、加载器和出错前做了什么。贴日志前记得遮住个人信息。

## 致谢

启动器的下载、版本管理和界面设计参考了 [PCL2](https://github.com/Meloong-Git/PCL)、[PCL-CE](https://github.com/PCL-Community/PCL-CE)、[HMCL](https://github.com/HMCL-dev/HMCL) 和 [SJMCL](https://github.com/UNIkeEN/SJMCL)。感谢这些项目的开发者，也感谢 [BMCLAPI](https://bmclapi2.bangbang93.com/) 和各镜像站的维护者。

[延边大学方块同好会](https://ybumua.homes/) · [GPL-3.0-or-later](LICENSE)
