use clap::{Parser, Subcommand};
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{self, Command};

const DEFAULT_API: &str = "https://marketplace-api.codefaraaz.workers.dev";

#[derive(Parser)]
#[command(name = "fvrvz-market", version, about = "Publish projects & packages to fvrvz.market")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Save ADMIN_API_KEY and verify connection
    Login {
        #[arg(long)]
        token: Option<String>,
        #[arg(long)]
        api: Option<String>,
    },
    /// Detect project metadata from current directory and publish to D1
    Publish {
        #[arg(long)]
        yes: bool,
        #[arg(long)]
        slug: Option<String>,
        #[arg(long)]
        name: Option<String>,
        #[arg(long)]
        tagline: Option<String>,
        #[arg(long)]
        category: Option<String>,
        #[arg(long)]
        landing: Option<String>,
        #[arg(long)]
        github: Option<String>,
        #[arg(long)]
        featured: bool,
        #[arg(long = "private")]
        is_private: bool,
    },
    /// List all registered projects in fvrvz.market
    List,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct CliConfig {
    api_url: String,
    token: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct InstallMethod {
    label: String,
    command: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PublishPayload {
    slug: String,
    name: String,
    tagline: String,
    description: String,
    category: String,
    ecosystem: String,
    language: String,
    version: String,
    license: String,
    github_url: String,
    landing_page: String,
    tags: Vec<String>,
    install_methods: Vec<InstallMethod>,
    featured: bool,
    is_private: bool,
}

#[derive(Deserialize)]
struct PackageJson {
    name: Option<String>,
    version: Option<String>,
    description: Option<String>,
    license: Option<String>,
    homepage: Option<String>,
    keywords: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct ProjectsListResponse {
    projects: Vec<ProjectSummary>,
}

#[derive(Deserialize)]
struct ProjectSummary {
    slug: String,
    category: String,
    version: String,
    stats: StatsSummary,
}

#[derive(Deserialize)]
struct StatsSummary {
    total: u64,
}

#[derive(Deserialize)]
struct PublishResponse {
    ok: Option<bool>,
    error: Option<String>,
    project: Option<PublishedProject>,
}

#[derive(Deserialize)]
struct PublishedProject {
    name: String,
}

fn rc_path() -> PathBuf {
    let home = env::var("HOME")
        .or_else(|_| env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join(".fvrvz-market.json")
}

fn load_config() -> CliConfig {
    let path = rc_path();
    let mut cfg = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<CliConfig>(&raw).ok())
        .unwrap_or_default();

    if cfg.api_url.is_empty() {
        cfg.api_url = env::var("MARKETPLACE_API_URL").unwrap_or_else(|_| DEFAULT_API.to_string());
    }
    cfg.api_url = cfg.api_url.trim_end_matches('/').to_string();

    if cfg.token.is_empty() {
        cfg.token = env::var("MARKETPLACE_ADMIN_KEY").unwrap_or_default();
    }
    cfg
}

fn save_config(cfg: &CliConfig) -> io::Result<()> {
    let path = rc_path();
    let json = serde_json::to_string_pretty(cfg)?;
    fs::write(&path, json)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    }
    Ok(())
}

fn prompt(label: &str, default: Option<&str>) -> String {
    match default {
        Some(d) => print!("{label} [{d}]: "),
        None => print!("{label}: "),
    }
    let _ = io::stdout().flush();
    let mut line = String::new();
    let _ = io::stdin().read_line(&mut line);
    let trimmed = line.trim().to_string();
    if trimmed.is_empty() {
        default.unwrap_or("").to_string()
    } else {
        trimmed
    }
}

fn normalize_github_url(remote: &str) -> String {
    let trimmed = remote.trim().trim_end_matches(".git");
    if let Some(rest) = trimmed.strip_prefix("git@github.com:") {
        return format!("https://github.com/{rest}");
    }
    if trimmed.starts_with("https://github.com/") {
        return trimmed.to_string();
    }
    String::new()
}

fn slugify(input: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in input.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() {
            out.push(lower);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

fn detect_project(cwd: &Path) -> PublishPayload {
    let folder_name = cwd
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("project")
        .to_string();

    let git_remote = Command::new("git")
        .args(["remote", "get-url", "origin"])
        .current_dir(cwd)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let github_url = normalize_github_url(&git_remote);
    let mut slug = slugify(&folder_name);
    if slug.is_empty() {
        slug = "project".to_string();
    }
    let mut name = folder_name.clone();
    let mut tagline = format!("{folder_name} — built by Faraaz Khan.");
    let mut description = tagline.clone();
    let mut category = "package".to_string();
    let mut ecosystem = "typescript".to_string();
    let mut language = "TypeScript".to_string();
    let mut version = "1.0.0".to_string();
    let mut license = "MIT".to_string();
    let mut landing_page = String::new();
    let mut tags: Vec<String> = Vec::new();
    let mut install_methods: Vec<InstallMethod> = Vec::new();

    let pkg_path = cwd.join("package.json");
    let cargo_path = cwd.join("Cargo.toml");
    let gomod_path = cwd.join("go.mod");
    let pubspec_path = cwd.join("pubspec.yaml");

    if pkg_path.exists() {
        if let Ok(raw) = fs::read_to_string(&pkg_path) {
            if let Ok(pkg) = serde_json::from_str::<PackageJson>(&raw) {
                if let Some(pkg_name) = pkg.name {
                    let clean = pkg_name.split('/').next_back().unwrap_or(&pkg_name);
                    slug = slugify(clean);
                    name = pkg_name.clone();
                    install_methods.push(InstallMethod {
                        label: "npm".to_string(),
                        command: format!("npm install {pkg_name}"),
                    });
                }
                if let Some(v) = pkg.version {
                    version = v;
                }
                if let Some(d) = pkg.description {
                    tagline = d.chars().take(180).collect();
                    description = d;
                }
                if let Some(l) = pkg.license {
                    license = l;
                }
                if let Some(hp) = pkg.homepage {
                    if hp.starts_with("http://") || hp.starts_with("https://") {
                        landing_page = hp;
                    }
                }
                if let Some(kw) = pkg.keywords {
                    tags = kw.into_iter().take(8).collect();
                }
                ecosystem = "npm".to_string();
                language = "TypeScript / JS".to_string();
            }
        }
    } else if cargo_path.exists() {
        ecosystem = "rust".to_string();
        language = "Rust".to_string();
        if let Ok(raw) = fs::read_to_string(&cargo_path) {
            for line in raw.lines() {
                let t = line.trim();
                if let Some(val) = t.strip_prefix("name = ") {
                    let clean = val.trim_matches('"').trim();
                    if !clean.is_empty() {
                        slug = slugify(clean);
                        name = clean.to_string();
                        install_methods.push(InstallMethod {
                            label: "cargo".to_string(),
                            command: format!("cargo install {clean}"),
                        });
                    }
                } else if let Some(val) = t.strip_prefix("version = ") {
                    let clean = val.trim_matches('"').trim();
                    if !clean.is_empty() {
                        version = clean.to_string();
                    }
                }
            }
        }
    } else if gomod_path.exists() {
        ecosystem = "go".to_string();
        language = "Go".to_string();
        if let Ok(raw) = fs::read_to_string(&gomod_path) {
            if let Some(line) = raw.lines().find(|l| l.trim_start().starts_with("module ")) {
                if let Some(module_path) = line.split_whitespace().nth(1) {
                    install_methods.push(InstallMethod {
                        label: "go get".to_string(),
                        command: format!("go get {module_path}"),
                    });
                }
            }
        }
    } else if pubspec_path.exists() {
        ecosystem = "flutter".to_string();
        language = "Dart / Flutter".to_string();
        category = "app".to_string();
    }

    PublishPayload {
        slug: slug.clone(),
        name,
        tagline,
        description,
        category,
        ecosystem,
        language,
        version,
        license,
        github_url: if github_url.is_empty() {
            format!("https://github.com/fvrvz/{slug}")
        } else {
            github_url
        },
        landing_page,
        tags,
        install_methods,
        featured: false,
        is_private: false,
    }
}

fn cmd_login(token: Option<String>, api: Option<String>) {
    let current = load_config();
    let api_url = api
        .unwrap_or(current.api_url)
        .trim_end_matches('/')
        .to_string();
    let token_val = token.unwrap_or_else(|| prompt("Enter ADMIN_API_KEY", None));
    if token_val.is_empty() {
        eprintln!("Error: token is required.");
        process::exit(1);
    }

    let client = reqwest::blocking::Client::new();
    let res = client
        .get(format!("{api_url}/api/admin/me"))
        .bearer_auth(&token_val)
        .send();

    match res {
        Ok(r) if r.status().is_success() => {
            let cfg = CliConfig {
                api_url,
                token: token_val,
            };
            if let Err(err) = save_config(&cfg) {
                eprintln!("Failed to save config: {err}");
                process::exit(1);
            }
            println!("✅ Authenticated and saved credentials to {}", rc_path().display());
        }
        Ok(r) => {
            eprintln!("Authentication failed ({}). Check ADMIN_API_KEY and {api_url}.", r.status());
            process::exit(1);
        }
        Err(err) => {
            eprintln!("Request failed: {err}");
            process::exit(1);
        }
    }
}

fn cmd_publish(
    yes: bool,
    slug: Option<String>,
    name: Option<String>,
    tagline: Option<String>,
    category: Option<String>,
    landing: Option<String>,
    github: Option<String>,
    featured: bool,
    is_private: bool,
) {
    let cfg = load_config();
    if cfg.token.is_empty() {
        eprintln!("Not logged in. Run: fvrvz-market login --token <ADMIN_API_KEY>");
        process::exit(1);
    }

    let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut payload = detect_project(&cwd);
    if let Some(v) = slug { payload.slug = v; }
    if let Some(v) = name { payload.name = v; }
    if let Some(v) = tagline { payload.tagline = v; }
    if let Some(v) = category { payload.category = v; }
    if let Some(v) = landing { payload.landing_page = v; }
    if let Some(v) = github { payload.github_url = v; }
    payload.featured = featured;
    payload.is_private = is_private;

    if !yes {
        payload.slug = prompt("Slug", Some(&payload.slug));
        payload.name = prompt("Name", Some(&payload.name));
        payload.tagline = prompt("Tagline", Some(&payload.tagline));
        payload.category = prompt("Category (package|ui-kit|saas|app)", Some(&payload.category));
        payload.github_url = prompt("GitHub URL", Some(&payload.github_url));
        payload.landing_page = prompt("Landing URL (optional)", Some(&payload.landing_page));
    }

    let client = reqwest::blocking::Client::new();
    let res = client
        .post(format!("{}/api/admin/projects", cfg.api_url))
        .bearer_auth(&cfg.token)
        .json(&payload)
        .send();

    match res {
        Ok(r) => {
            let status = r.status();
            let parsed = r.json::<PublishResponse>().ok();
            if status.is_success() && parsed.as_ref().and_then(|p| p.ok).unwrap_or(false) {
                let display = parsed
                    .and_then(|p| p.project)
                    .map(|p| p.name)
                    .unwrap_or_else(|| payload.name.clone());
                println!("🚀 Published \"{display}\" -> https://marketplace.byfaraaz.com/item/{}", payload.slug);
            } else {
                let err_msg = parsed
                    .and_then(|p| p.error)
                    .unwrap_or_else(|| "Unknown error".to_string());
                eprintln!("❌ Publish failed ({status}): {err_msg}");
                process::exit(1);
            }
        }
        Err(err) => {
            eprintln!("❌ Request error: {err}");
            process::exit(1);
        }
    }
}

fn cmd_list() {
    let cfg = load_config();
    let client = reqwest::blocking::Client::new();
    let res = client.get(format!("{}/api/projects", cfg.api_url)).send();
    match res {
        Ok(r) if r.status().is_success() => {
            if let Ok(data) = r.json::<ProjectsListResponse>() {
                for p in data.projects {
                    println!(
                        "- {:<24} {:<10} v{:<10} ({} downloads)",
                        p.slug, p.category, p.version, p.stats.total
                    );
                }
            }
        }
        Ok(r) => {
            eprintln!("Failed to list projects ({})", r.status());
            process::exit(1);
        }
        Err(err) => {
            eprintln!("Request error: {err}");
            process::exit(1);
        }
    }
}

fn main() {
    let cli = Cli::parse();
    match cli.command {
        Commands::Login { token, api } => cmd_login(token, api),
        Commands::Publish {
            yes,
            slug,
            name,
            tagline,
            category,
            landing,
            github,
            featured,
            is_private,
        } => cmd_publish(yes, slug, name, tagline, category, landing, github, featured, is_private),
        Commands::List => cmd_list(),
    }
}
