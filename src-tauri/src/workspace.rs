use crate::backend::{invalid, Outcome, Params, Reply, Request};
use postgres::Transaction;
use serde_json::{json, Value};

fn rpc(tx: &mut Transaction, name: &str, body: &Value) -> Outcome {
    // Derive every SQL identifier, argument and cast from this allowlist.
    let fields = match name {
        "save_reflection" => "p_id p_reflection",
        "topic_history" => "p_topic_id",
        "restore_study_backup" => "p_id p_checksum",
        "focus_workspace" => "p_request",
        "focus_topic_seconds" => "",
        "focus_order_subjects" => "p_ids",
        "focus_delete_subject" => "p_id p_name",
        "focus_save_arc" => "p_arc",
        "focus_save_interval" => "p_row p_edit p_break",
        "save_practice_result" => "p_command",
        "save_odd_library" | "save_ruang_workspace" => {
            "p_data p_expected_revision p_expected_user_id"
        }
        "save_reading_position" => "p_position p_expected_revision p_expected_user_id",
        "save_user_client_state" => "p_patch",
        "create_odd_focus_handoff" => "p_handoff",
        "consume_odd_focus_handoff" => "p_nonce",
        "create_user_backup" => "p_kind p_label",
        _ => return Err(invalid()),
    };
    let mut args = vec![];
    for key in fields.split_whitespace() {
        if body.get(key).is_none() {
            return Err(invalid());
        }
        let text = format!("($1::jsonb->>'{key}')");
        args.push(match key {
            "p_ids" => "array(select jsonb_array_elements_text($1::jsonb->'p_ids'))".into(),
            "p_topic_id" | "p_checksum" | "p_id" | "p_name" | "p_nonce" | "p_kind" | "p_label" => {
                text
            }
            "p_edit" | "p_break" => format!("{text}::boolean"),
            "p_expected_revision" => format!("{text}::bigint"),
            "p_expected_user_id" => format!("{text}::uuid"),
            _ => format!("($1::jsonb->'{key}')"),
        });
    }
    let sql = format!("select to_jsonb(public.{name}({}))", args.join(","));
    let row = if args.is_empty() {
        tx.query_one(&sql, &[])?
    } else {
        tx.query_one(&sql, &[body])?
    };
    Ok(Reply::ok(
        row.get::<_, Option<Value>>(0).unwrap_or_default(),
    ))
}

fn equal<'a>(q: &'a Params, k: &str) -> Result<&'a str, Reply> {
    q.get(k)
        .and_then(|s| s.strip_prefix("eq."))
        .filter(|s| !s.is_empty())
        .ok_or_else(invalid)
}

fn range(s: &str) -> Result<(i64, i64), Reply> {
    let (a, b) = s.split_once('-').ok_or_else(invalid)?;
    let parse = |s: &str| {
        s.parse::<i64>()
            .ok()
            .filter(|_| s.len() <= 10 && s.bytes().all(|b| b.is_ascii_digit()))
            .ok_or_else(invalid)
    };
    let (a, b) = (parse(a)?, parse(b)?);
    if b < a {
        return Err(invalid());
    }
    Ok((a, (b - a + 1).min(1000)))
}

fn read(tx: &mut Transaction, t: &str, q: &Params, req: &Request) -> Outcome {
    let mut header = None;
    let rows = match t {
        "study_sessions" if q.contains_key("id") => tx.query(
            "select jsonb_build_object('id',id,'date',date,'started',segments->0->0) from public.study_sessions where id=$1",
            &[&equal(q,"id")?],
        )?,
        "reading_positions" => tx.query(
            "select to_jsonb(r) from public.reading_positions r where material_id=$1",
            &[&equal(q, "material_id")?],
        )?,
        "reading_highlights" => tx.query(
            "select to_jsonb(h) from public.reading_highlights h order by h.created_at,h.id",
            &[],
        )?,
        "user_client_state" => tx.query(
            "select to_jsonb(s)-'user_id' from public.user_client_state s",
            &[],
        )?,
        "client_backups" => {
            let cols = if q.get("includePayload").is_some_and(|v| v == "1") {
                "to_jsonb(b)-'user_id'"
            } else {
                "jsonb_build_object('id',b.id,'kind',b.kind,'label',b.label,'checksum',b.checksum,'created_at',b.created_at)"
            };
            tx.query(&format!("select {cols} from public.client_backups b order by b.created_at desc,b.id limit 100"),&[])?
        }
        "odd_library_workspaces" | "ruang_workspaces" => {
            let cols = if q.get("select").is_some_and(|v| v == "revision") {
                "revision"
            } else {
                "data,revision,updated_at"
            };
            tx.query(
                &format!("select to_jsonb(w) from (select {cols} from public.{t}) w"),
                &[],
            )?
        }
        _ => {
            let order = match t {
                "subjects" => "sort_order,id",
                "study_sessions" | "breaks" | "tasks" | "ddays" | "syllabus_nodes"
                | "focus_arcs" | "practice_attempts" | "practice_volumes" => "id",
                "day_offs" | "study_days" => "date",
                "user_settings" | "active_timer" => "user_id",
                _ => return Err(invalid()),
            };
            let (offset, limit) = range(req.range.as_deref().unwrap_or("0-999"))?;
            let rows=tx.query(&format!("select to_jsonb(t)-'user_id'-'created_at',count(*) over() from public.{t} t order by {order} limit $1 offset $2"),&[&limit,&offset])?;
            header = Some(match rows.first() {
                Some(r) => format!(
                    "{offset}-{}/{}",
                    offset + rows.len() as i64 - 1,
                    r.get::<_, i64>(1)
                ),
                None if offset > 0 => "*/*".into(),
                None => "*/0".into(),
            });
            rows
        }
    };
    let mut result = Reply::ok(json!(rows
        .iter()
        .map(|r| r.get::<_, Value>(0))
        .collect::<Vec<_>>()));
    result.range = header;
    Ok(result)
}

fn insert(tx: &mut Transaction, t: &str, req: &Request) -> Outcome {
    let fields = match t {
        "subjects" => "id name color archived pinned sort_order",
        "tasks" => "id subject_id subject_name title date status estimate_minutes topic_id",
        "ddays" => "id title date",
        "day_offs" => "date",
        "syllabus_nodes" => {
            "id subject_id subject_name parent_id title stage odd_topic_id legacy_stage"
        }
        "user_settings" => "daily_goal_minutes streak_min_minutes time_zone day_start_hour updated_at",
        "active_timer" => "draft updated_at",
        "study_sessions" => {
            "id subject_id topic_id subject_name kind date start_time duration_seconds segments context"
        }
        "breaks" => "id kind segments",
        "focus_arcs" => "id name start_date end_date active",
        "reading_highlights" => "id material_id page_id anchor_start anchor_end quote color style",
        _ => return Err(invalid()),
    };
    let conflict = if t == "day_offs" {
        "on conflict do nothing".into()
    } else if req.prefer.as_deref() == Some("resolution=merge-duplicates") && t != "subjects" {
        let key = if matches!(t, "user_settings" | "active_timer") {
            "user_id"
        } else {
            "user_id,id"
        };
        let assignments = fields
            .split_whitespace()
            .filter(|&k| k != "id")
            .map(|k| format!("{k}=excluded.{k}"))
            .collect::<Vec<_>>()
            .join(",");
        format!("on conflict ({key}) do update set {assignments}")
    } else {
        String::new()
    };
    let fields = fields.replace(' ', ",");
    tx.execute(&format!("insert into public.{t} ({fields}) select {fields} from jsonb_populate_record(null::public.{t},$1::jsonb) {conflict}"),&[&req.body])?;
    Ok(Reply::empty())
}

pub fn query(tx: &mut Transaction, user: &str, t: &str, q: &Params, req: &Request) -> Outcome {
    if req.body.get("user_id").is_some_and(|v| v != user)
        || (q.contains_key("user_id") && equal(q, "user_id")? != user)
    {
        return Err(Reply::error(403, "ACCOUNT_CHANGED"));
    }
    match req.method.as_str() {
        "GET" => return read(tx, t, q, req),
        "POST" => {
            return match t.strip_prefix("rpc/") {
                Some(name) => rpc(tx, name, &req.body),
                None => insert(tx, t, req),
            }
        }
        "DELETE"
            if matches!(
                t,
                "subjects"
                    | "tasks"
                    | "study_sessions"
                    | "breaks"
                    | "ddays"
                    | "day_offs"
                    | "syllabus_nodes"
                    | "focus_arcs"
                    | "reading_highlights"
            ) =>
        {
            let (filter, value) = if t == "syllabus_nodes" && q.contains_key("or") {
                let (a, b) = q["or"]
                    .strip_prefix("(id.eq.")
                    .and_then(|s| s.strip_suffix(')'))
                    .and_then(|s| s.split_once(",parent_id.eq."))
                    .ok_or_else(invalid)?;
                if a != b {
                    return Err(invalid());
                }
                (
                    "(id=$1 or parent_id=$1)",
                    serde_json::from_str::<String>(a).map_err(|_| invalid())?,
                )
            } else if t == "day_offs" {
                ("date=$1::text::date", equal(q, "date")?.to_owned())
            } else {
                ("id=$1", equal(q, "id")?.to_owned())
            };
            tx.execute(&format!("delete from public.{t} where {filter}"), &[&value])?;
        }
        "PATCH" => {
            let fields = match t {
                "subjects" => "name color archived pinned sort_order",
                "tasks" => "status date subject_name",
                "study_sessions" => "subject_name",
                "syllabus_nodes" => "stage subject_name",
                "practice_attempts" => "results",
                "focus_arcs" => "active",
                "reading_highlights" => "color style",
                _ => return Err(invalid()),
            };
            let set = fields
                .split_whitespace()
                .filter(|&k| req.body.get(k).is_some())
                .map(|k| format!("{k}=(jsonb_populate_record(null::public.{t},$1::jsonb)).{k}"))
                .collect::<Vec<_>>();
            if set.is_empty() || set.len() != req.body.as_object().ok_or_else(invalid)?.len() {
                return Err(invalid());
            }
            let (filter, value) = if matches!(t, "tasks" | "study_sessions" | "syllabus_nodes")
                && q.get("subject_name").is_some_and(|v| v == "is.null")
            {
                (
                    "subject_id=$2 and subject_name is null",
                    equal(q, "subject_id")?,
                )
            } else if t == "focus_arcs" && q.get("active").is_some_and(|v| v == "eq.true") {
                ("active=$2::text::boolean", "true")
            } else {
                ("id=$2", equal(q, "id")?)
            };
            tx.execute(
                &format!("update public.{t} set {} where {filter}", set.join(",")),
                &[&req.body, &value],
            )?;
        }
        _ => return Err(invalid()),
    }
    Ok(Reply::empty())
}

#[test]
fn limits() {
    assert_eq!(range("200-3000").unwrap(), (200, 1000));
    for s in ["1-0", "-4", "0-99999999999", "0-1;"] {
        assert!(range(s).is_err());
    }
}
