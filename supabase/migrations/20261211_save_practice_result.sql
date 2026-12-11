begin;

create or replace function public.save_practice_result(p_command jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  attempt_id text;
  attempt_title text;
  attempt_date text;
  subject_id text;
  new_name text;
  selected_subject public.subjects%rowtype;
  saved_attempt public.practice_attempts%rowtype;
  field_name text;
  metric_value numeric;
  metrics jsonb := '{}'::jsonb;
  correct_count numeric;
  wrong_count numeric;
  blank_count numeric;
  total_count numeric;
  completed_count numeric;
  score_value numeric;
  score_max numeric;
  duration_seconds integer;
  answered_count numeric;
  counted numeric;
  result_rows jsonb;
  previous_result jsonb;
  whitespace text := U&'[\0009-\000d\0020\00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]';
  supplementary text := U&'[^\+010000-\+10ffff]';
  -- ECMAScript subject names exclude Unicode control and format characters.
  name_controls text := U&'[\0001-\001f\007f-\009f\00ad\0600-\0605\061c\06dd\070f\0890-\0891\08e2\180e\200b-\200f\202a-\202e\2060-\2064\2066-\206f\feff\fff9-\fffb\+0110bd\+0110cd\+013430-\+01343f\+01bca0-\+01bca3\+01d173-\+01d17a\+0e0001\+0e0020-\+0e007f]';
  colors text[] := array['ungu', 'biru', 'hijau', 'jingga', 'merah', 'teal', 'kuning', 'merah-muda'];
begin
  if owner_id is null then
    raise exception 'Sign in to save a result.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_command) is distinct from 'object'
    or p_command ->> 'action' is distinct from 'practice-save' then
    raise exception 'Invalid result.' using errcode = '22023';
  end if;
  if p_command - array['action', 'id', 'subjectId', 'newSubjectName', 'title', 'date',
    'durationSeconds', 'correct', 'wrong', 'blank', 'total', 'completed', 'score', 'scoreMax'] <> '{}'::jsonb then
    raise exception 'Unexpected result field.' using errcode = '22023';
  end if;
  attempt_id := lower(p_command ->> 'id');
  if attempt_id is null or attempt_id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    raise exception 'Invalid result ID.' using errcode = '22023';
  end if;
  attempt_title := regexp_replace(p_command ->> 'title', '^' || whitespace || '+|' || whitespace || '+$', '', 'g');
  if jsonb_typeof(p_command -> 'title') is distinct from 'string'
    or char_length(attempt_title) + char_length(regexp_replace(attempt_title, supplementary, '', 'g')) not between 1 and 120 then
    raise exception 'Enter a title of up to 120 characters.' using errcode = '22023';
  end if;
  attempt_date := p_command ->> 'date';
  if jsonb_typeof(p_command -> 'date') is distinct from 'string'
    or attempt_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Enter a valid result date.' using errcode = '22023';
  end if;
  perform attempt_date::date;

  subject_id := p_command ->> 'subjectId';
  new_name := p_command ->> 'newSubjectName';
  if (subject_id is null) = (new_name is null) then
    raise exception 'Select a subject or enter a new subject name.' using errcode = '22023';
  end if;
  if subject_id is not null then
    if jsonb_typeof(p_command -> 'subjectId') <> 'string'
      or char_length(subject_id) > 120 or subject_id !~ '[^[:space:]]' then
      raise exception 'Select a valid subject.' using errcode = '22023';
    end if;
  else
    new_name := btrim(regexp_replace(normalize(new_name, NFC), whitespace || '+', ' ', 'g'));
    if jsonb_typeof(p_command -> 'newSubjectName') <> 'string'
      or char_length(new_name) + char_length(regexp_replace(new_name, supplementary, '', 'g')) not between 1 and 100
      or new_name ~ name_controls then
      raise exception 'Enter a valid subject name.' using errcode = '22023';
    end if;
  end if;

  foreach field_name in array array['correct', 'wrong', 'blank', 'total', 'completed', 'score', 'scoreMax', 'durationSeconds']
  loop
    metric_value := null;
    if p_command ->> field_name is not null then
      if jsonb_typeof(p_command -> field_name) <> 'number' then
        raise exception 'Enter a valid % value.', field_name using errcode = '22023';
      end if;
      metric_value := (p_command ->> field_name)::numeric;
      if metric_value not between 0 and 1000000
        or (field_name not in ('score', 'scoreMax') and metric_value <> trunc(metric_value)) then
        raise exception 'Enter a valid % value.', field_name using errcode = '22023';
      end if;
    end if;
    metrics := metrics || jsonb_build_object(field_name, metric_value);
  end loop;
  correct_count := (metrics ->> 'correct')::numeric;
  wrong_count := (metrics ->> 'wrong')::numeric;
  blank_count := (metrics ->> 'blank')::numeric;
  total_count := (metrics ->> 'total')::numeric;
  completed_count := (metrics ->> 'completed')::numeric;
  score_value := (metrics ->> 'score')::numeric;
  score_max := (metrics ->> 'scoreMax')::numeric;
  duration_seconds := (metrics ->> 'durationSeconds')::numeric::integer;
  if score_max is not null and (score_max = 0 or score_value is null or score_value > score_max) then
    raise exception 'Score must be within its scale.' using errcode = '22023';
  end if;
  if coalesce(correct_count, wrong_count, blank_count, total_count, completed_count, score_value) is null then
    raise exception 'Enter at least one result metric.' using errcode = '22023';
  end if;
  answered_count := coalesce(correct_count, 0) + coalesce(wrong_count, 0);
  counted := answered_count + coalesce(blank_count, 0);
  if counted > total_count or
    (correct_count is not null and wrong_count is not null and blank_count is not null and counted <> total_count) then
    raise exception 'Answer counts must match the total.' using errcode = '22023';
  end if;
  if answered_count > completed_count or completed_count > total_count or completed_count + blank_count <> total_count then
    raise exception 'Completed count does not match the answer counts or total.' using errcode = '22023';
  end if;
  if duration_seconds = 0 or duration_seconds % 60 <> 0 then
    raise exception 'Enter the duration in whole minutes.' using errcode = '22023';
  end if;

  -- Serialize uses of the same result ID, including attempts that name different subjects.
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text || ':' || attempt_id, 0));
  select a.* into saved_attempt from public.practice_attempts a
    where a.user_id = owner_id and a.id = attempt_id;

  metrics := metrics - 'durationSeconds';
  if saved_attempt.id is not null then
    previous_result := saved_attempt.results -> 0;
    if saved_attempt.verification <> 'manual' or jsonb_array_length(saved_attempt.results) <> 1
      or saved_attempt.title <> attempt_title or saved_attempt.date is distinct from attempt_date
      or saved_attempt.duration_seconds is distinct from duration_seconds
      or (previous_result - array['subjectId', 'enteredSubjectName', 'subjectName']) is distinct from metrics
      or (subject_id is not null and (previous_result ->> 'subjectId') is distinct from subject_id)
      or (new_name is not null and lower(previous_result ->> 'enteredSubjectName') is distinct from lower(new_name)) then
      raise exception 'This result ID is already in use. Check Result history before retrying.' using errcode = '23505';
    end if;
    select s.* into selected_subject from public.subjects s
      where s.user_id = owner_id and s.id = previous_result ->> 'subjectId';
    return jsonb_build_object('status', 'unchanged', 'attempt', to_jsonb(saved_attempt),
      'subject', case when selected_subject.id is not null then to_jsonb(selected_subject) else null end);
  end if;

  if subject_id is not null then
    select s.* into selected_subject from public.subjects s
      where s.user_id = owner_id and s.id = subject_id for update;
  else
    select s.* into selected_subject from public.subjects s
      where s.user_id = owner_id and lower(s.name) = lower(new_name) for update;
  end if;
  if selected_subject.id is null and new_name is not null then
    insert into public.subjects (user_id, id, name, color, sort_order)
    select owner_id, attempt_id || ':subject', new_name, colors[(count(*) % 8)::integer + 1],
      coalesce(max(s.sort_order), -1) + 1
    from public.subjects s where s.user_id = owner_id
    on conflict (user_id, (lower(name))) do nothing
    returning * into selected_subject;
    if selected_subject.id is null then
      select s.* into selected_subject from public.subjects s
        where s.user_id = owner_id and lower(s.name) = lower(new_name) for update;
    end if;
  end if;

  if selected_subject.id is null then
    raise exception 'Select an active subject.' using errcode = '23505';
  end if;
  if selected_subject.archived then
    raise exception 'This subject is archived. Restore it before saving a result.' using errcode = '23505';
  end if;
  metrics := metrics || jsonb_build_object('subjectId', selected_subject.id);
  if new_name is not null then
    metrics := metrics || jsonb_build_object('enteredSubjectName', new_name);
  end if;
  result_rows := jsonb_build_array(metrics);
  insert into public.practice_attempts (user_id, id, title, date, duration_seconds, verification, results)
  values (owner_id, attempt_id, attempt_title, attempt_date, duration_seconds, 'manual', result_rows)
  returning * into saved_attempt;

  return jsonb_build_object('status', 'saved', 'attempt', to_jsonb(saved_attempt), 'subject', to_jsonb(selected_subject));
end;
$$;

revoke all on function public.save_practice_result(jsonb) from public, anon;
grant execute on function public.save_practice_result(jsonb) to authenticated;

commit;
