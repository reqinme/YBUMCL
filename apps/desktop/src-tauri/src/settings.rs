//! 启动器全局设置：落在数据目录的 `settings.json`，缺失或损坏时回落到默认值。
//!
//! 只保存「跨实例」的偏好；每个实例自己的内存/Java/玩家名仍在实例记录里。

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::portable::Paths;

const SETTINGS_FILE: &str = "settings.json";
const SCHEMA_VERSION: u32 = 15;
/// 默认堆内存：现代版本 2 GB 起，低于 1 GB 很多模组包会直接 OOM。
pub const DEFAULT_MEMORY_MB: u32 = 4096;
pub const MAX_MEMORY_MB: u32 = 32768;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct OrbitAppearance {
    pub scale_percent: Option<u16>,
    pub density: Option<String>,
    pub theme: String,
    pub custom: Option<OrbitColors>,
    pub opacity: u8,
    pub effects: String,
    pub show_splash: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct OrbitColors {
    pub disk: String,
    pub tile: String,
    pub accent: String,
    pub text: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct LiquidGlass {
    pub desktop: bool,
    pub frost: u8,
    pub bend: u8,
    pub motion: u8,
}

impl Default for LiquidGlass {
    fn default() -> Self {
        Self { desktop: false, frost: 54, bend: 78, motion: 76 }
    }
}

impl LiquidGlass {
    fn clamp_values(&mut self) {
        self.frost = self.frost.min(100);
        self.bend = self.bend.min(100);
        self.motion = self.motion.min(100);
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppearanceTheme {
    Original,
    #[default]
    #[serde(other)]
    Liquid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub classic_theme: AppearanceTheme,
    pub orbit_theme: AppearanceTheme,
    pub classic_glass: Option<LiquidGlass>,
    // 保留旧字段作为环形模式的参数，桌面采样授权只在这里生效。
    pub liquid_glass: LiquidGlass,
    pub player_motion: String,
    pub schema_version: u32,
    /// 新建实例时的默认玩家名。
    pub username: String,
    /// 新建实例时的默认堆内存（MB）。
    pub memory_mb: u32,
    /// 新建实例时的默认 Java；空串表示每次自动挑最合适的。
    pub java_path: String,
    /// 是否播放启动动画。
    pub show_splash: bool,
    /// 下载源策略：`sequential`（测速优选，默认）、`race`（两者竞速）、`official-first`、`mirror-first`、
    /// `mirror-only`、`official-only`。没有镜像路由的文件永远只走官方。
    #[serde(default)]
    pub download_strategy: Option<String>,
    #[serde(default = "default_acceleration")]
    pub acceleration: String,
    /// 版本隔离：`all`（默认，每个版本自己的 mods/存档）、`off`（全部共用 .minecraft）。
    #[serde(default = "default_isolation_mode")]
    pub isolation_mode: String,
    /// 「安装光球」的颜色（`#rrggbb`），点安装后飞向下载圆环的那颗球。
    /// 「安装光球」的颜色（`#rrggbb`），点安装后飞向下载圆环的那颗球。
    #[serde(default = "default_install_ball_color")]
    pub install_ball_color: String,
    /// 界面效果：dynamic 精致（兼容旧版动态）、smooth 流畅、static 静态。
    #[serde(default = "default_effects")]
    pub effects: String,
    /// 经典和环形共用的页面切换方式。
    pub page_transition: String,

    /// 工具页里被放进「便捷功能」的卡片 id（`disk`/`cache`/`clean`/`java`/`shortcuts`/`about`）。
    /// 只影响是否多显示一份，卡片本身始终留在自己的分类里。
    #[serde(default)]
    pub toolbox_pins: Vec<String>,
    /// 启动游戏前做一次内存优化（清待机列表，需要管理员权限）。
    #[serde(default)]
    pub memory_optimize: bool,
    /// 全局默认窗口标题；实例里留空时用它。
    #[serde(default)]
    pub window_title: String,
    /// 启动器可见性：`keep`（保持不动，默认）或 `minimize`（游戏启动后最小化）。
    #[serde(default = "default_launcher_visibility")]
    pub launcher_visibility: String,
    /// 进程优先级：`realtime` / `high` / `above` / `normal`（默认） / `below` / `idle`。
    #[serde(default = "default_process_priority")]
    pub process_priority: String,
    /// 窗口大小：`default`（默认）或 `1280x720` / `1600x900` / `1920x1080`。
    #[serde(default = "default_window_size")]
    pub window_size: String,
    #[serde(default = "default_proxy_mode")]
    pub proxy_mode: String,
    #[serde(default)]
    pub proxy_url: String,
    /// 下载时把其它已登记游戏目录里的资源（按 SHA1 命中）直接复制过来，不再重复下载。
    #[serde(default = "default_true")]
    pub reuse_game_folders: bool,
    /// 最大线程数：同时下载的线程上限，1..=256（PCL 同款，默认 64）。
    pub concurrent_downloads: u32,
    /// 下载协议：false = HTTP/1.1（默认，每文件一条连接），true = HTTP/2（多路复用）。
    /// 实测 h2 会把多线程下载合回一条 TCP，通常更慢，只有个别源反过来。
    #[serde(default)]
    pub use_http2: bool,
    /// 全局限速档位（0..=42，PCL 的 `ToolDownloadSpeed`）：42 表示不限速，
    /// 0..=14 每档 0.1 MB/s，15..=31 每档 0.5 MB/s，32..=41 每档 1 MB/s。
    #[serde(default = "default_speed_tier")]
    pub download_speed: u32,
    /// 旧字段：限速（KB/s，0 = 不限），仅用于读老配置；迁移到档位后不再保存。
    #[serde(default, skip_serializing)]
    pub speed_limit: u32,
    /// 旧字段：下载源，仅用于读老配置（下次保存后消失）。
    #[serde(default, skip_serializing)]
    pub download_source: String,
    /// 旧字段：是否竞速，仅用于读老配置（下次保存后消失）。
    #[serde(default, skip_serializing)]
    pub mirror_race: bool,
    /// 首页左侧实例栏是否收起。
    pub home_rail_collapsed: bool,
    pub orbit_mode: bool,
    pub orbit_appearance: Option<OrbitAppearance>,
    /// 内容与实例的版本/加载器不匹配时是否给黄字提示（仍可下载）。
    pub compat_warning: bool,
    /// 下载社区资源时的文件名格式（0..=4，与 PCL 的 NameFormatV2 一致）。
    #[serde(default = "default_name_format")]
    pub file_name_format: u8,
    /// 实例模组列表的排版：0 = 名称在上、文件名在下（默认）；1 = 反过来。
    #[serde(default)]
    pub mod_name_layout: u8,
    /// 装模组时缺失前置怎么办：0 弹窗（默认）/ 1 直接下载前置 / 2 不管。
    #[serde(default)]
    pub missing_deps_mode: u8,
    /// 内容列表每页条数（10..=100），与 PCL 的 compPageSize 类似，默认 40。
    pub page_size: u32,
    /// 内容页左栏宽度百分比（25..=65），默认 38。
    pub split_ratio: u32,
    /// 版本页左栏宽度百分比（12..=30），全局一份，默认 16。
    pub versions_split_ratio: u32,
    /// 分组时忽略 Quilt（PCL 的 `Config.Download.Comp.IgnoreQuilt`，默认关）。
    pub ignore_quilt: bool,
    /// 下载社区资源与安装包时是否弹系统「另存为」。
    #[serde(default = "default_true")]
    pub ask_save_location: bool,
    /// 整合包：true = 下载后直接装成实例，false = 只把 .mrpack 存下来。
    pub modpack_install: bool,
    /// 世界包：true = 解压进 `saves`，false = 只把 zip 存进 `downloads`。
    #[serde(default = "default_true")]
    pub world_extract: bool,
    /// 顶部导航切换时药丸滑动的时长（毫秒，0 = 不滑动，120..=600 常用）。
    #[serde(default = "default_nav_slide_ms")]
    pub nav_slide_ms: u32,
    /// 用户添加的游戏目录，以及被改过名的目录（`name` 为空串表示用默认名字）。
    #[serde(default)]
    pub game_folders: Vec<FolderEntry>,
    /// 版本页左栏的显示顺序（绝对路径）。不在表里的目录排在后面。
    #[serde(default)]
    pub folder_order: Vec<String>,
    /// 当前选中的游戏目录；空串表示用默认目录（exe 同级 `.minecraft`）。
    #[serde(default)]
    pub active_game_folder: String,
}

/// 版本页左栏里的一条游戏目录。自动发现的目录只在「改过名」时才落进设置。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FolderEntry {
    /// 绝对路径，不含末尾分隔符。
    pub path: String,
    /// 显示名；空串表示用默认名字（当前文件夹 / 官方启动器文件夹 / 目录名）。
    pub name: String,
    /// true = 用户手动「添加已有文件夹」进来的。
    pub added: bool,
}

/// 目录显示名的长度上限（与 PCL 一致：1–30 字）。
pub const MAX_FOLDER_NAME: usize = 30;

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            username: "Steve".into(),
            memory_mb: DEFAULT_MEMORY_MB,
            java_path: String::new(),
            show_splash: true,
            download_strategy: Some("sequential".into()),
            acceleration: default_acceleration(),
            isolation_mode: "all".into(),
            install_ball_color: default_install_ball_color(),
            effects: default_effects(),
            page_transition: "soft".into(),
            toolbox_pins: Vec::new(),
            memory_optimize: false,
            window_title: String::new(),
            launcher_visibility: default_launcher_visibility(),
            process_priority: default_process_priority(),
            window_size: default_window_size(),
            proxy_mode: default_proxy_mode(),
            proxy_url: String::new(),
            reuse_game_folders: true,
            download_source: String::new(),
            concurrent_downloads: 64,
            use_http2: false,
            download_speed: launcher_core::download::SPEED_TIER_UNLIMITED,
            speed_limit: 0,
            mirror_race: true,
            home_rail_collapsed: false,
            orbit_mode: false,
            classic_theme: AppearanceTheme::default(),
            orbit_theme: AppearanceTheme::default(),
            classic_glass: None,
            liquid_glass: LiquidGlass::default(),
            player_motion: "gentle".into(),
            orbit_appearance: None,
            page_size: default_page_size(),
            split_ratio: default_split_ratio(),
            versions_split_ratio: default_versions_split_ratio(),
            ignore_quilt: false,
            compat_warning: true,
            file_name_format: 4,
            mod_name_layout: 0,
            missing_deps_mode: 0,
            ask_save_location: true,
            modpack_install: true,
            world_extract: true,
            nav_slide_ms: default_nav_slide_ms(),
            game_folders: Vec::new(),
            folder_order: Vec::new(),
            active_game_folder: String::new(),
        }
    }
}

fn default_launcher_visibility() -> String {
    "keep".into()
}

fn default_process_priority() -> String {
    "normal".into()
}

fn default_proxy_mode() -> String {
    "adaptive".into()
}

fn default_window_size() -> String {
    "default".into()
}

fn default_effects() -> String {
    "dynamic".to_owned()
}

fn default_install_ball_color() -> String {
    "#a8cc84".into()
}

fn default_acceleration() -> String { "smart".into() }

fn default_isolation_mode() -> String {
    "all".into()
}

fn default_true() -> bool {
    true
}

fn default_speed_tier() -> u32 {
    launcher_core::download::SPEED_TIER_UNLIMITED
}

fn default_name_format() -> u8 {
    4
}

fn default_nav_slide_ms() -> u32 {
    220
}

impl Settings {
    /// 把越界/空白的值拉回可用范围，避免手改 json 把启动搞坏。
    pub fn sanitized(mut self) -> Self {
        if self.username.trim().is_empty() {
            self.username = "Steve".into();
        }
        self.username = self.username.trim().chars().take(24).collect();
        self.memory_mb = self.memory_mb.clamp(512, MAX_MEMORY_MB);
        self.liquid_glass.clamp_values();
        // 旧版两种模式共用一组滑块。首次读取时复制一次，此后独立保存。
        let classic = self.classic_glass.get_or_insert_with(|| self.liquid_glass.clone());
        classic.desktop = false;
        classic.clamp_values();
        if self.player_motion != "rich" {
            self.player_motion = "gentle".into();
        }
        if !matches!(self.effects.as_str(), "static" | "smooth" | "dynamic") {
            self.effects = default_effects();
        }
        if self.page_transition != "slide" {
            self.page_transition = "soft".into();
        }
        // 三个启动选项只认白名单，认不出的回落到默认。
        self.window_title = self.window_title.trim().chars().take(128).collect();
        self.launcher_visibility = if self.launcher_visibility == "minimize" {
            "minimize".into()
        } else {
            "keep".into()
        };
        self.process_priority = match self.process_priority.as_str() {
            "realtime" | "high" | "above" | "below" | "idle" => self.process_priority.clone(),
            _ => "normal".into(),
        };
        // v15：原默认“跟随系统”改为自适应，保留用户指定的直连和手动代理。
        self.proxy_mode = match self.proxy_mode.as_str() {
            "direct" => "direct",
            "manual" => "manual",
            "system" if self.schema_version >= 15 => "system",
            _ => "adaptive",
        }.into();
        self.proxy_url = self.proxy_url.trim().chars().take(256).collect();
        self.window_size = match self.window_size.as_str() {
            "1280x720" | "1600x900" | "1920x1080" => self.window_size.clone(),
            _ => "default".into(),
        };
        if !matches!(self.acceleration.as_str(), "economy" | "smart" | "fast") {
            self.acceleration = default_acceleration();
        }
        self.concurrent_downloads = self.concurrent_downloads.clamp(1, 256);
        // 老配置（KB/s）迁到档位；新配置只认档位。
        if self.schema_version < 3 && self.speed_limit > 0 {
            self.download_speed = launcher_core::download::tier_for_limit(self.speed_limit as u64 * 1024);
        }
        self.speed_limit = 0;
        self.download_speed = self.download_speed.min(launcher_core::download::SPEED_TIER_UNLIMITED);
        self.page_size = self.page_size.clamp(10, 50);
        self.split_ratio = self.split_ratio.clamp(25, 65);
        self.versions_split_ratio = self.versions_split_ratio.clamp(12, 30);
        self.nav_slide_ms = self.nav_slide_ms.min(600);
        // 隔离只有两种现象：隔离版本 / 不隔离版本。
        self.isolation_mode = if self.isolation_mode == "off" {
            "off".into()
        } else {
            "all".into()
        };
        if self.missing_deps_mode > 2 {
            self.missing_deps_mode = 0;
        }
        if self.mod_name_layout > 1 {
            self.mod_name_layout = 0;
        }
        if self.file_name_format > 4 {
            self.file_name_format = 4;
        }
        // v4：默认策略从「竞速」改为「顺序换源」；v3 及更早存下的 race 是旧默认值，跟着迁移。
        if self.schema_version < 4 && self.download_strategy.as_deref() == Some("race") {
            self.download_strategy = Some("sequential".into());
        }
        // 新配置优先；老配置（download_source + mirror_race）映射过来。
        let parsed = self
            .download_strategy
            .as_deref()
            .and_then(launcher_core::download::DownloadStrategy::parse);
        let strategy = parsed.unwrap_or_else(|| {
            launcher_core::download::DownloadStrategy::from_legacy(
                &self.download_source,
                self.mirror_race,
            )
        });
        self.download_strategy = Some(strategy.as_str().to_owned());
        self.download_source = String::new();
        self.mirror_race = false;
        // 游戏目录表：去掉空路径与重复项（Windows 下按不区分大小写去重）。
        let mut seen: Vec<String> = Vec::new();
        self.game_folders.retain(|entry| {
            let path = entry.path.trim().trim_end_matches(['\\', '/']).to_owned();
            if path.is_empty() || seen.iter().any(|kept| kept.eq_ignore_ascii_case(&path)) {
                return false;
            }
            seen.push(path);
            true
        });
        for entry in self.game_folders.iter_mut() {
            entry.path = entry.path.trim().trim_end_matches(['\\', '/']).to_owned();
            entry.name = entry.name.trim().chars().take(MAX_FOLDER_NAME).collect();
        }
        let mut order: Vec<String> = Vec::new();
        self.folder_order.retain(|path| {
            let path = path.trim().trim_end_matches(['\\', '/']).to_owned();
            if path.is_empty() || order.iter().any(|kept| kept.eq_ignore_ascii_case(&path)) {
                return false;
            }
            order.push(path);
            true
        });
        self.folder_order = order;
        self.active_game_folder = self
            .active_game_folder
            .trim()
            .trim_end_matches(['\\', '/'])
            .to_owned();
        self.install_ball_color = match self.install_ball_color.as_str() {
            value
                if value.len() == 7
                    && value.starts_with('#')
                    && value[1..].chars().all(|ch| ch.is_ascii_hexdigit()) =>
            {
                value.to_ascii_lowercase()
            }
            _ => default_install_ball_color(),
        };
        let mut pins: Vec<String> = Vec::new();
        for pin in std::mem::take(&mut self.toolbox_pins) {
            let pin = pin.trim().to_ascii_lowercase();
            if pin.is_empty() || pins.contains(&pin) {
                continue;
            }
            pins.push(pin);
        }
        self.toolbox_pins = pins;
        self.schema_version = SCHEMA_VERSION;
        self
    }
}

#[cfg(test)]
mod motion_tests {
    use super::Settings;

    #[test]
    fn adaptive_proxy_migrates_only_the_old_default() {
        assert_eq!(Settings::default().proxy_mode, "adaptive");
        for (schema, mode, expected) in [
            (14, "system", "adaptive"),
            (14, "direct", "direct"),
            (14, "manual", "manual"),
            (15, "system", "system"),
            (15, "adaptive", "adaptive"),
        ] {
            let mut old = Settings::default();
            old.schema_version = schema;
            old.proxy_mode = mode.into();
            old.download_strategy = Some("official-only".into());
            let saved = old.sanitized();
            assert_eq!(saved.proxy_mode, expected);
            assert_eq!(saved.download_strategy.as_deref(), Some("official-only"));
        }
    }

    #[test]
    fn player_motion_round_trips_and_defaults_to_gentle() {
        let old: Settings = serde_json::from_str("{}").unwrap();
        assert_eq!(old.player_motion, "gentle");
        for (input, expected) in [("rich", "rich"), ("gentle", "gentle"), ("other", "gentle")] {
            let value = serde_json::json!({"playerMotion": input});
            let settings: Settings = serde_json::from_value(value).unwrap();
            assert_eq!(serde_json::to_value(settings.sanitized()).unwrap()["playerMotion"], expected);
        }
    }

    #[test]
    fn themes_migrate_and_round_trip_independently() {
        let old: Settings = serde_json::from_str(
            r#"{"liquidGlass":{"desktop":true,"frost":17,"motion":82}}"#,
        ).unwrap();
        let mut saved = serde_json::to_value(old.sanitized()).unwrap();
        assert_eq!(saved["orbitTheme"], "liquid");
        assert_eq!(saved["classicTheme"], "liquid");
        assert_eq!(saved["classicGlass"]["frost"], 17);
        assert_eq!(saved["classicGlass"]["desktop"], false);
        saved["classicTheme"] = "original".into();
        saved["classicGlass"]["frost"] = 135.into();
        saved["classicGlass"]["desktop"] = true.into();
        saved["orbitTheme"] = "unknown".into();
        let settings: Settings = serde_json::from_value(saved).unwrap();
        let result = serde_json::to_value(settings.sanitized()).unwrap();
        assert_eq!(result["classicTheme"], "original");
        assert_eq!(result["orbitTheme"], "liquid");
        assert_eq!(result["classicGlass"]["desktop"], false);
        assert_eq!(result["classicGlass"]["frost"], 100);
        assert_eq!(result["liquidGlass"]["frost"], 17);
        assert_eq!(result["liquidGlass"]["desktop"], true);
    }

    #[test]
    fn glass_is_opt_in_and_preserves_adjustments() {
        let old: Settings = serde_json::from_str("{}").unwrap();
        assert!(!old.liquid_glass.desktop);
        let new: Settings = serde_json::from_str(
            r#"{"liquidGlass":{"desktop":true,"frost":0,"bend":112}}"#,
        ).unwrap();
        let saved = serde_json::to_value(new.sanitized()).unwrap();
        assert_eq!(saved["liquidGlass"], serde_json::json!({
            "desktop":true,"frost":0,"bend":100,"motion":76
        }));
    }

    #[test]
    fn old_settings_and_motion_modes_round_trip() {
        let old: Settings = serde_json::from_str(r#"{"effects":"static"}"#).unwrap();
        let mut settings = old.sanitized();
        assert_eq!(settings.effects, "static");
        assert_eq!(settings.page_transition, "soft");
        settings.page_transition = "slide".into();
        for mode in ["smooth", "dynamic", "static"] {
            settings.effects = mode.into();
            let json = serde_json::to_string(&settings).unwrap();
            let restored = serde_json::from_str::<Settings>(&json).unwrap().sanitized();
            assert_eq!(restored.effects, mode);
            assert_eq!(restored.page_transition, "slide");
        }
        settings.effects = "unknown".into();
        settings.page_transition = "unknown".into();
        let fallback = settings.sanitized();
        assert_eq!(fallback.effects, "dynamic");
        assert_eq!(fallback.page_transition, "soft");
    }
}

pub fn settings_path(paths: &Paths) -> PathBuf {
    paths.data_dir().join(SETTINGS_FILE)
}

/// 读取设置；文件不存在、损坏或不是合法 JSON 时都返回默认值而不是报错。
pub fn load(paths: &Paths) -> Settings {
    let Some(raw) = read_file(&settings_path(paths)) else {
        return Settings::default();
    };
    let stale = raw.schema_version < SCHEMA_VERSION;
    let settings = raw.sanitized();
    // 迁移只在内存里做的话，文件里会一直留着旧值（例如 v3 的 race），下次启动还要重迁一遍。
    if stale {
        let _ = save(paths, settings.clone());
    }
    settings
}

pub fn save(paths: &Paths, settings: Settings) -> Result<Settings, String> {
    let settings = settings.sanitized();
    let path = settings_path(paths);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| io_message(parent, e))?;
    }
    let json =
        serde_json::to_string_pretty(&settings).map_err(|e| format!("无法序列化设置：{e}"))?;
    let temporary = path.with_extension("json.part");
    fs::write(&temporary, json).map_err(|e| io_message(&temporary, e))?;
    fs::rename(&temporary, &path).map_err(|e| io_message(&path, e))?;
    Ok(settings)
}

fn read_file(path: &Path) -> Option<Settings> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn io_message(path: &Path, error: io::Error) -> String {
    format!("{}: {error}", path.display())
}

/// 内容列表每页条数的默认值。
fn default_page_size() -> u32 {
    40
}

/// 左栏宽度的默认百分比。
fn default_split_ratio() -> u32 {
    38
}

fn default_versions_split_ratio() -> u32 {
    16
}
