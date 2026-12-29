//! Markdown roadmap table parser ported from `legacy/src/lib/parser.ts`.

use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Errors returned while parsing a markdown roadmap table.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum ParseError {
    #[error("Could not find a valid Markdown table header.")]
    MissingHeader,
}

/// A parsed topic belonging to a milestone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedTopic {
    pub title: String,
    pub done: bool,
}

impl ParsedTopic {
    /// Converts a legacy topic string (possibly prefixed with `[x]` or `[ ]`) into a structured topic.
    pub fn from_raw(raw: &str) -> Self {
        let trimmed = raw.trim();
        if let Some(rest) = trimmed
            .strip_prefix("[x]")
            .or_else(|| trimmed.strip_prefix("[X]"))
        {
            Self {
                title: rest.trim().to_string(),
                done: true,
            }
        } else if let Some(rest) = trimmed.strip_prefix("[ ]") {
            Self {
                title: rest.trim().to_string(),
                done: false,
            }
        } else {
            Self {
                title: trimmed.to_string(),
                done: false,
            }
        }
    }
}

/// A milestone parsed from a markdown roadmap table row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedMilestone {
    pub day_number: u32,
    pub title: String,
    pub objective: String,
    pub topics: Vec<ParsedTopic>,
    pub duration_days: u32,
}

/// Parses a markdown roadmap table into structured milestones and topics.
pub fn parse_markdown_table(markdown: &str) -> Result<Vec<ParsedMilestone>, ParseError> {
    let raw_rows = parse_markdown_table_raw(markdown)?;
    Ok(raw_rows
        .into_iter()
        .map(|row| ParsedMilestone {
            day_number: row.day_number,
            title: row.title,
            objective: row.objective,
            topics: row
                .topics
                .iter()
                .map(|t| ParsedTopic::from_raw(t))
                .collect(),
            duration_days: row.duration_days,
        })
        .collect())
}

/// Legacy-compatible raw output matching `legacy/src/lib/parser.ts` (keeps `[x]` / `[ ]` prefixes).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawParsedMilestone {
    pub day_number: u32,
    pub title: String,
    pub objective: String,
    pub topics: Vec<String>,
    pub duration_days: u32,
}

/// Parses a markdown roadmap table returning raw topic strings exactly as `legacy/src/lib/parser.ts` does.
pub fn parse_markdown_table_raw(markdown: &str) -> Result<Vec<RawParsedMilestone>, ParseError> {
    let lines: Vec<&str> = markdown.trim().split('\n').collect();

    let looks_like_header = |line: &str| {
        let lower = line.to_lowercase();
        line.contains('|') && (lower.contains("day") || lower.contains("milestone"))
    };
    // Prefer a line with the `| --- |` row under it, so text above the table is not taken for one.
    let header_index = (0..lines.len())
        .find(|&i| {
            looks_like_header(lines[i]) && lines.get(i + 1).is_some_and(|l| is_separator_row(l))
        })
        .or_else(|| lines.iter().position(|line| looks_like_header(line)))
        .ok_or(ParseError::MissingHeader)?;

    let has_separator = lines
        .get(header_index + 1)
        .is_some_and(|l| is_separator_row(l));
    let body_start = if has_separator {
        header_index + 2
    } else {
        header_index + 1
    };

    let headers = split_table_cells(lines[header_index]);
    let lower_headers: Vec<String> = headers.iter().map(|h| h.trim().to_lowercase()).collect();

    let mut claimed = vec![false; headers.len()];
    let find_and_claim = |claimed: &mut [bool], pred: &dyn Fn(&str) -> bool| -> Option<usize> {
        let idx = lower_headers
            .iter()
            .enumerate()
            .find_map(|(i, h)| (!claimed[i] && pred(h)).then_some(i))?;
        claimed[idx] = true;
        Some(idx)
    };

    let task_col_idx = find_and_claim(&mut claimed, &|h| {
        h.contains("topics") || h.contains("tasks") || h.contains("checklist")
    });
    let duration_col_idx = find_and_claim(&mut claimed, &|h| {
        h.contains("duration")
            || h.contains("allocated days")
            || h == "days"
            || h.ends_with(" days")
    });
    let objective_col_idx = find_and_claim(&mut claimed, &|h| {
        h.contains("objective") || h.contains("description") || h.contains("goal")
    });
    let mut title_col_idx = find_and_claim(&mut claimed, &|h| h.contains("title"));
    let mut day_col_idx = find_and_claim(&mut claimed, &|h| {
        h == "day"
            || h.starts_with("day ")
            || h.starts_with("day#")
            || h == "#"
            || h == "no"
            || h == "no."
    });
    if let Some(mi) = lower_headers
        .iter()
        .enumerate()
        .find_map(|(i, h)| (!claimed[i] && h.contains("milestone")).then_some(i))
    {
        if title_col_idx.is_none() && day_col_idx.is_some() {
            claimed[mi] = true;
            title_col_idx = Some(mi);
        } else if day_col_idx.is_none() && title_col_idx.is_some() {
            claimed[mi] = true;
            day_col_idx = Some(mi);
        } else if title_col_idx.is_none() {
            claimed[mi] = true;
            title_col_idx = Some(mi);
        }
    }
    let next_unclaimed = |claimed: &mut [bool]| -> Option<usize> {
        let idx = claimed.iter().position(|&c| !c)?;
        claimed[idx] = true;
        Some(idx)
    };
    if day_col_idx.is_none() && title_col_idx.is_none() {
        day_col_idx = next_unclaimed(&mut claimed);
        title_col_idx = next_unclaimed(&mut claimed);
    } else if title_col_idx.is_none() {
        title_col_idx = next_unclaimed(&mut claimed);
    }
    let objective_col_idx = objective_col_idx.or_else(|| next_unclaimed(&mut claimed));

    let mut roadmap = Vec::new();
    for row in lines.iter().skip(body_start) {
        if !row.contains('|') {
            if !roadmap.is_empty() {
                break;
            }
            continue;
        }
        if is_separator_row(row) {
            if !roadmap.is_empty() {
                break;
            }
            continue;
        }
        let cells = split_table_cells(row);
        if cells.len() < 2 || cells.iter().all(|cell| cell.is_empty()) {
            continue;
        }

        let day_number = day_col_idx
            .and_then(|idx| cells.get(idx))
            .and_then(|c| parse_day_number(c))
            .unwrap_or_else(|| roadmap.len() as u32 + 1);

        let cleaned_title = title_col_idx
            .and_then(|idx| cells.get(idx))
            .map(|c| single_line(&clean_cell(c)))
            .unwrap_or_default();
        let title = if cleaned_title.is_empty() {
            "Untitled Milestone".to_string()
        } else {
            cleaned_title
        };

        let objective = objective_col_idx
            .and_then(|idx| cells.get(idx))
            .map(|c| clean_cell(c).trim().to_string())
            .unwrap_or_default();

        let topics = match task_col_idx {
            Some(idx) => extract_topic_strings(cells.get(idx).map_or("", String::as_str)),
            None => Vec::new(),
        };

        let duration_days = duration_col_idx
            .and_then(|idx| cells.get(idx))
            .and_then(|cell| js_parse_int(cell))
            .filter(|&n| n > 0)
            .and_then(|n| u32::try_from(n).ok())
            .unwrap_or(7);

        roadmap.push(RawParsedMilestone {
            day_number,
            title,
            objective,
            topics,
            duration_days,
        });
    }

    Ok(roadmap)
}

fn parse_day_number(cell: &str) -> Option<u32> {
    if let Some(n) = js_parse_int(cell).filter(|&n| n > 0) {
        return u32::try_from(n).ok();
    }
    let trimmed = cell.trim();
    let lower = trimmed.to_ascii_lowercase();
    for prefix in ["day", "milestone", "week", "#"] {
        if let Some(rest) = lower.strip_prefix(prefix) {
            let suffix = &trimmed[trimmed.len() - rest.len()..];
            let suffix = suffix.trim_start_matches(|c: char| {
                c.is_whitespace() || matches!(c, ':' | '.' | '#' | '-')
            });
            if let Some(n) = js_parse_int(suffix).filter(|&n| n > 0) {
                return u32::try_from(n).ok();
            }
        }
    }
    None
}

/// Formats text for a table cell so that [`parse_markdown_table`] reads the same text back.
pub fn escape_table_cell(raw: &str) -> String {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let mut out = String::with_capacity(normalized.len());
    for (i, ch) in normalized.char_indices() {
        match ch {
            '\n' => {
                // Keep a closing backslash from escaping the tag.
                if out.ends_with('\\') {
                    out.push(' ');
                }
                out.push_str("<br>");
            }
            '|' => {
                // Double any immediately preceding backslashes so odd/even parity round-trips.
                let trailing_bs = out.bytes().rev().take_while(|&b| b == b'\\').count();
                for _ in 0..trailing_bs {
                    out.push('\\');
                }
                out.push_str("\\|");
            }
            '<' if html_tag(&normalized[i..]).is_some() => out.push_str("\\<"),
            _ => out.push(ch),
        }
    }
    out
}

/// Formats one topic for the checklist cell, like [`escape_table_cell`].
pub fn escape_topic_cell(raw: &str) -> String {
    let line = raw.replace(['\r', '\n'], " ");
    let mut out = String::with_capacity(line.len());
    for (i, ch) in line.char_indices() {
        let is_break = ch == '\\' && is_escaped_newline(&line[i..]);
        let is_box = ch == '['
            && is_checkbox(&line[i..])
            && (at_topic_start(&line[..i]) || line[..i].ends_with('\\'));
        if is_break || is_box {
            out.push('\\');
        }
        out.push(ch);
    }
    escape_table_cell(&out)
}

fn is_separator_row(line: &str) -> bool {
    line.contains('-')
        && line
            .chars()
            .all(|c| matches!(c, '|' | '-' | ':') || c.is_whitespace())
}

/// Splits a table row on unescaped `|` (respecting consecutive backslash parity), keeping empty cells.
fn split_table_cells(line: &str) -> Vec<String> {
    let trimmed = line.trim();
    let mut cells = Vec::new();
    let mut cell = String::new();
    for ch in trimmed.chars() {
        if ch != '|' {
            cell.push(ch);
        } else {
            let bs_count = cell.bytes().rev().take_while(|&b| b == b'\\').count();
            if bs_count > 0 {
                cell.truncate(cell.len() - bs_count);
                for _ in 0..(bs_count / 2) {
                    cell.push('\\');
                }
                if bs_count % 2 == 1 {
                    cell.push('|');
                } else {
                    cells.push(std::mem::take(&mut cell));
                }
            } else {
                cells.push(std::mem::take(&mut cell));
            }
        }
    }
    // Text after the last pipe is a cell only when the row has no closing pipe.
    if !cell.trim().is_empty() {
        cells.push(cell);
    }
    if trimmed.starts_with('|') && !cells.is_empty() {
        cells.remove(0);
    }
    cells.iter().map(|cell| cell.trim().to_string()).collect()
}

const HTML_TAGS: &[&str] = &[
    "a",
    "abbr",
    "b",
    "big",
    "blockquote",
    "br",
    "center",
    "code",
    "del",
    "details",
    "div",
    "em",
    "font",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "i",
    "img",
    "ins",
    "kbd",
    "li",
    "mark",
    "ol",
    "p",
    "pre",
    "s",
    "small",
    "span",
    "strike",
    "strong",
    "sub",
    "summary",
    "sup",
    "u",
    "ul",
];

const HTML_BOOL_ATTRS: &[&str] = &[
    "open", "disabled", "checked", "readonly", "hidden", "selected", "multiple", "required",
    "nowrap", "controls", "loop", "muted",
];

fn valid_html_attributes(attrs: &str) -> bool {
    let mut rest = attrs.trim();
    while !rest.is_empty() {
        let name_len = rest
            .bytes()
            .take_while(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b':'))
            .count();
        if name_len == 0 {
            return false;
        }
        let name = &rest[..name_len];
        rest = rest[name_len..].trim_start();
        if let Some(after_eq) = rest.strip_prefix('=') {
            rest = after_eq.trim_start();
            if let Some(quote) = rest.chars().next().filter(|&c| c == '"' || c == '\'') {
                let inner = &rest[1..];
                let Some(end) = inner.find(quote) else {
                    return false;
                };
                rest = inner[end + 1..].trim_start();
            } else {
                let val_len = rest
                    .bytes()
                    .take_while(|b| {
                        !b.is_ascii_whitespace() && !matches!(b, b'<' | b'>' | b'"' | b'\'' | b'=')
                    })
                    .count();
                if val_len == 0 {
                    return false;
                }
                rest = rest[val_len..].trim_start();
            }
        } else if !HTML_BOOL_ATTRS.contains(&name.to_ascii_lowercase().as_str()) {
            return false;
        }
    }
    true
}

/// Matches a known HTML tag at the start of `text`, returning `(name, is_closing, length)`.
/// Anything else that starts with `<`, such as `a < b`, `<p and a = b>`, or `Vec<T>`, is ordinary text.
fn html_tag(text: &str) -> Option<(String, bool, usize)> {
    let inner = &text[..text.find('>')?];
    let body = inner.strip_prefix('<')?;
    let (is_closing, body) = match body.strip_prefix('/') {
        Some(rest) => (true, rest),
        None => (false, body),
    };
    let name_len = body.bytes().take_while(u8::is_ascii_alphanumeric).count();
    let (name, rest) = body.split_at(name_len);
    let attributes = rest.trim_end_matches('/').trim();
    if is_closing {
        if !rest.trim().is_empty() {
            return None;
        }
    } else if !attributes.is_empty()
        && !(rest.starts_with(char::is_whitespace) && valid_html_attributes(attributes))
    {
        return None;
    }
    // A single capital is more likely a type parameter, as in `Vec<S>`.
    if name.len() == 1 && name.bytes().all(|b| b.is_ascii_uppercase()) {
        return None;
    }
    let name = name.to_ascii_lowercase();
    HTML_TAGS
        .contains(&name.as_str())
        .then_some((name, is_closing, inner.len() + 1))
}

/// Removes known HTML tags, turning `<br>`, `<li>`, `</p>`, and `</div>` into line breaks.
fn clean_cell(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(ch) = rest.chars().next() {
        if ch == '<' {
            if let Some((name, is_closing, len)) = html_tag(rest) {
                if name == "br"
                    || (!is_closing && name == "li")
                    || (is_closing
                        && matches!(name.as_str(), "p" | "div")
                        && !out.is_empty()
                        && !out.ends_with('\n'))
                {
                    out.truncate(out.trim_end_matches(' ').len());
                    out.push('\n');
                }
                rest = &rest[len..];
                continue;
            }
        }
        if ch == '\\' {
            if let Some((_, _, len)) = html_tag(&rest[1..]) {
                out.push_str(&rest[1..=len]);
                rest = &rest[1 + len..];
                continue;
            }
        }
        out.push(ch);
        rest = &rest[ch.len_utf8()..];
    }
    out
}

fn single_line(text: &str) -> String {
    text.split('\n')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Mimics JavaScript `parseInt` on base-10 leading integers.
fn js_parse_int(input: &str) -> Option<i64> {
    let trimmed = input.trim_start();
    let (sign, rest) = if let Some(r) = trimmed.strip_prefix('-') {
        (-1_i64, r)
    } else if let Some(r) = trimmed.strip_prefix('+') {
        (1_i64, r)
    } else {
        (1_i64, trimmed)
    };

    let digit_len = rest.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digit_len == 0 {
        return None;
    }

    rest[..digit_len].parse::<i64>().ok().map(|v| v * sign)
}

fn split_plain_topics(input: &str) -> Vec<String> {
    split_topic_delimiters(input)
        .into_iter()
        .map(|s| {
            let s = s.trim();
            s.strip_prefix("- ")
                .or_else(|| s.strip_prefix("* "))
                .unwrap_or(s)
                .trim()
                .to_string()
        })
        // Leftover punctuation, or a dash used for "none", is not a topic.
        .filter(|s| {
            !s.is_empty()
                && !s
                    .chars()
                    .all(|c| c.is_ascii_punctuation() || matches!(c, '–' | '—'))
        })
        .collect()
}

fn extract_topic_strings(task_cell: &str) -> Vec<String> {
    let clean = expand_escaped_newlines(&clean_cell(task_cell));
    let has_any_checkbox = clean.split('\n').any(|line| {
        line.match_indices('[')
            .any(|(i, _)| is_checkbox(&line[i..]) && at_topic_start(&line[..i]))
    });
    if has_any_checkbox {
        return extract_mixed_checkbox_lines(&clean);
    }

    split_plain_topics(&clean)
}

/// Whether `text` starts with a typed-out `\n`. One followed by a small letter is kept as text,
/// since it is more likely a word such as LaTeX's `\nabla`.
fn is_escaped_newline(text: &str) -> bool {
    text.strip_prefix("\\n")
        .is_some_and(|rest| !rest.starts_with(|c: char| c.is_ascii_lowercase()))
}

/// Turns a typed-out `\n` into a line break, and `\\n` into the text `\n`.
fn expand_escaped_newlines(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(ch) = rest.chars().next() {
        if is_escaped_newline(rest) {
            if out.ends_with('\\') {
                out.push('n');
            } else {
                out.push('\n');
            }
            rest = &rest[2..];
        } else {
            out.push(ch);
            rest = &rest[ch.len_utf8()..];
        }
    }
    out
}

/// Whether `text` starts with `[ ]`, `[x]` or `[X]`.
fn is_checkbox(text: &str) -> bool {
    matches!(text.as_bytes(), [b'[', b' ' | b'x' | b'X', b']', ..])
}

/// Whether a new topic can start after `before`, so `arr[x]` is not read as a checkbox.
fn at_topic_start(before: &str) -> bool {
    before
        .chars()
        .next_back()
        .is_none_or(|c| c.is_whitespace() || matches!(c, ';' | ',' | '•' | '-' | '*'))
}

fn extract_mixed_checkbox_lines(input: &str) -> Vec<String> {
    let mut topics = Vec::new();
    for line in input.split('\n') {
        let starts: Vec<usize> = line
            .match_indices('[')
            .map(|(i, _)| i)
            .filter(|&i| is_checkbox(&line[i..]) && at_topic_start(&line[..i]))
            .collect();
        if starts.is_empty() {
            topics.extend(split_plain_topics(line));
            continue;
        }
        let prefix = line[..starts[0]].trim();
        if !prefix.is_empty() {
            topics.extend(split_plain_topics(prefix));
        }
        for (n, &start) in starts.iter().enumerate() {
            let next = starts.get(n + 1).copied();
            let mut title = line[start + 3..next.unwrap_or(line.len())].trim();
            // Drop only the separator or bullet marker before the next checkbox.
            if next.is_some() {
                title = title
                    .strip_suffix([';', ',', '•'])
                    .unwrap_or(title)
                    .trim_end();
                if let Some(without_bullet) = title
                    .strip_suffix(" -")
                    .or_else(|| title.strip_suffix(" *"))
                {
                    title = without_bullet.trim_end();
                }
            }
            if title.is_empty() {
                continue;
            }
            let mark = if line[start..].starts_with("[ ]") {
                "[ ]"
            } else {
                "[x]"
            };
            let title = title
                .replace("\\[ ]", "[ ]")
                .replace("\\[x]", "[x]")
                .replace("\\[X]", "[X]");
            topics.push(format!("{mark} {title}"));
        }
    }
    topics
}

/// Returns the length of the bracketed text at the start of `text`, if it closes on the same line.
fn bracketed_len(text: &str) -> Option<usize> {
    let mut open = Vec::new();
    for (i, ch) in text.char_indices() {
        match ch {
            '(' => open.push(')'),
            '[' => open.push(']'),
            '{' => open.push('}'),
            '\n' => return None,
            _ if open.last() == Some(&ch) => {
                open.pop();
            }
            _ => {}
        }
        if open.is_empty() {
            return (i > 0).then_some(i + ch.len_utf8());
        }
    }
    None
}

fn split_topic_delimiters(input: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut i = 0;

    while let Some(ch) = input[i..].chars().next() {
        if matches!(ch, '\n' | ',' | '•' | ';') {
            parts.push(&input[start..i]);
            i += ch.len_utf8();
            start = i;
            continue;
        }

        if let Some(len) = bracketed_len(&input[i..]) {
            i += len;
            continue;
        }

        // A list number such as "2." stands on its own, unlike the one in "Python 3.12".
        if ch.is_ascii_digit() {
            let digits = input[i..]
                .bytes()
                .take_while(|b| b.is_ascii_digit())
                .count();
            let starts_word = input[..i]
                .chars()
                .next_back()
                .is_none_or(char::is_whitespace);
            let after = input[i + digits..].strip_prefix('.');
            if starts_word && after.is_some_and(|rest| rest.starts_with(char::is_whitespace)) {
                parts.push(&input[start..i]);
                i += digits + 1;
                start = i;
            } else {
                i += digits;
            }
            continue;
        }

        i += ch.len_utf8();
    }

    parts.push(&input[start..]);
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    fn topics(cell: &str) -> Vec<String> {
        extract_topic_strings(cell)
    }

    #[test]
    fn exported_text_reads_back_unchanged() {
        let texts = [
            "Arrays [1D]",
            "a | b \\| c",
            "x; y; ",
            "a < b and Vec<T>",
            "The <b> tag, <br> and </li>",
            "\\<b> already escaped",
            "tick [x] here \\[ ] there",
            "arr[x] arr\\[x]",
            "\\nabla, print \\n and \\\\n",
            "ends with \\",
            "C",
            "[ ] box first",
        ];
        for text in texts {
            let text = text.trim();
            let md = format!(
                "| Day | Milestone | Objective | Topics | Duration |\n|---|---|---|---|---|\n| 4 | {} | {} | [x] {}; [ ] {} | 3 |",
                escape_table_cell(text),
                escape_table_cell(&format!("{text}\n{text}")),
                escape_topic_cell(text),
                escape_topic_cell(text),
            );
            let row = &parse_markdown_table(&md).unwrap()[0];
            assert_eq!((row.day_number, row.duration_days), (4, 3), "{md}");
            assert_eq!(row.title, text, "{md}");
            assert_eq!(row.objective, format!("{text}\n{text}"), "{md}");
            assert_eq!(row.topics.len(), 2, "{md}");
            assert!(row.topics[0].done && !row.topics[1].done, "{md}");
            assert!(row.topics.iter().all(|t| t.title == text), "{md}");
        }
    }

    #[test]
    fn empty_cells_keep_their_column() {
        let md = "Mon | day off\n\n| Day | Milestone | Objective | Topics | Duration |\n|---|---|---|---|---|\n| 5 | Trees |  | [ ] BST | 4 |\n| | | | | |\n9 | Graphs | Walk them | BFS | 2";
        let rows = parse_markdown_table(md).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!((rows[0].objective.as_str(), rows[0].duration_days), ("", 4));
        assert_eq!(rows[0].topics[0].title, "BST");
        assert_eq!((rows[1].day_number, rows[1].duration_days), (9, 2));
    }

    #[test]
    fn plain_topic_lists_split_sensibly() {
        assert_eq!(
            topics("Sorting (quick, merge), Python 3.12, C, 1. Go 2. R"),
            ["Sorting (quick, merge)", "Python 3.12", "C", "Go", "R"]
        );
        assert_eq!(topics("- Loops<br>- Maps"), ["Loops", "Maps"]);
        assert_eq!(topics("<ul><li>A</li><li>B</li></ul>"), ["A", "B"]);
        assert_eq!(topics("Open (bracket, Next"), ["Open (bracket", "Next"]);
        assert!(topics("-").is_empty());
    }

    #[test]
    fn checkbox_lists_accept_common_separators() {
        assert_eq!(
            topics("[X] Loops, [ ] Maps; [ ] Arrays [1D]<br>- [x] Sets"),
            ["[x] Loops", "[ ] Maps", "[ ] Arrays [1D]", "[x] Sets"]
        );
    }
}
