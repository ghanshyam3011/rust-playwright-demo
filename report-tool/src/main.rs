//! Reads a Playwright JSON report and prints a summary: counts, percentiles,
//! slowest tests and slowest files. Output is identical to scripts/analyze-report.mjs.

use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::{env, fs, process};

// ---- Input: only the parts of the Playwright report we need (everything else is skipped) ----

#[derive(Deserialize)]
struct Report {
    #[serde(default)]
    suites: Vec<Suite>,
}

#[derive(Deserialize)]
struct Suite {
    #[serde(default)]
    file: Option<String>,
    #[serde(default)]
    specs: Vec<Spec>,
    #[serde(default)]
    suites: Vec<Suite>,
}

#[derive(Deserialize)]
struct Spec {
    title: String,
    #[serde(default)]
    file: Option<String>,
    #[serde(default)]
    tests: Vec<TestCase>,
}

#[derive(Deserialize)]
struct TestCase {
    status: String,
    #[serde(default)]
    results: Vec<TestResult>,
}

#[derive(Deserialize)]
struct TestResult {
    duration: u64,
}

// ---- Output ----

#[derive(Serialize)]
struct Slowest<'a> {
    title: &'a str,
    file: &'a str,
    duration_ms: u64,
}

#[derive(Serialize)]
struct FileTotal<'a> {
    file: &'a str,
    duration_ms: u64,
    tests: u64,
}

#[derive(Serialize)]
struct Summary<'a> {
    total: usize,
    passed: usize,
    failed: usize,
    flaky: usize,
    skipped: usize,
    total_duration_ms: u64,
    p50_ms: u64,
    p95_ms: u64,
    max_ms: u64,
    slowest: Vec<Slowest<'a>>,
    slowest_files: Vec<FileTotal<'a>>,
}

struct Flat<'a> {
    title: &'a str,
    file: &'a str,
    status: &'a str,
    duration: u64,
}

fn walk<'a>(suite: &'a Suite, inherited_file: &'a str, out: &mut Vec<Flat<'a>>) {
    let file = suite.file.as_deref().unwrap_or(inherited_file);
    for spec in &suite.specs {
        for t in &spec.tests {
            out.push(Flat {
                title: &spec.title,
                file: spec.file.as_deref().unwrap_or(file),
                status: &t.status,
                duration: t.results.iter().map(|r| r.duration).sum(),
            });
        }
    }
    for child in &suite.suites {
        walk(child, file, out);
    }
}

fn percentile(sorted: &[u64], p: f64) -> u64 {
    if sorted.is_empty() {
        return 0;
    }
    let rank = (p * sorted.len() as f64).ceil() as usize;
    sorted[rank.saturating_sub(1).min(sorted.len() - 1)]
}

fn main() {
    let Some(path) = env::args().nth(1) else {
        eprintln!("usage: report-tool <playwright-report.json>");
        process::exit(2);
    };
    let bytes = fs::read(&path).unwrap_or_else(|e| {
        eprintln!("cannot read {path}: {e}");
        process::exit(1);
    });
    let report: Report = serde_json::from_slice(&bytes).unwrap_or_else(|e| {
        eprintln!("invalid report JSON: {e}");
        process::exit(1);
    });

    let mut tests = Vec::new();
    for suite in &report.suites {
        walk(suite, "", &mut tests);
    }

    let mut durations: Vec<u64> = tests.iter().map(|t| t.duration).collect();
    durations.sort_unstable();

    let mut files: HashMap<&str, (u64, u64)> = HashMap::new();
    for t in &tests {
        let entry = files.entry(t.file).or_insert((0, 0));
        entry.0 += t.duration;
        entry.1 += 1;
    }

    let count = |status: &str| tests.iter().filter(|t| t.status == status).count();

    let mut by_duration: Vec<&Flat> = tests.iter().collect();
    by_duration.sort_unstable_by(|a, b| {
        b.duration
            .cmp(&a.duration)
            .then_with(|| a.file.cmp(b.file))
            .then_with(|| a.title.cmp(b.title))
    });

    let mut file_totals: Vec<(&str, u64, u64)> = files.iter().map(|(f, (d, n))| (*f, *d, *n)).collect();
    file_totals.sort_unstable_by(|a, b| match b.1.cmp(&a.1) {
        Ordering::Equal => a.0.cmp(b.0),
        other => other,
    });

    let summary = Summary {
        total: tests.len(),
        passed: count("expected"),
        failed: count("unexpected"),
        flaky: count("flaky"),
        skipped: count("skipped"),
        total_duration_ms: durations.iter().sum(),
        p50_ms: percentile(&durations, 0.5),
        p95_ms: percentile(&durations, 0.95),
        max_ms: durations.last().copied().unwrap_or(0),
        slowest: by_duration
            .iter()
            .take(10)
            .map(|t| Slowest { title: t.title, file: t.file, duration_ms: t.duration })
            .collect(),
        slowest_files: file_totals
            .iter()
            .take(5)
            .map(|(file, duration_ms, tests)| FileTotal { file, duration_ms: *duration_ms, tests: *tests })
            .collect(),
    };

    println!("{}", serde_json::to_string_pretty(&summary).expect("serialize summary"));
}
