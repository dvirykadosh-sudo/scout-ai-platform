# מודל הנתונים

נוצר אוטומטית מהמסד עצמו (`node tools/docs/data-model.mjs`), אחרי שכל המודולים יצרו את הטבלאות שלהם. **156 טבלאות, 155 קשרי מפתח זר.** כמעט כל טבלה שקשורה למשתמש נמחקת איתו (`ON DELETE CASCADE`).

## תרשים הקשרים המרכזיים

```mermaid
erDiagram
  activities ||--o{ activity_collaborators : "activity_id"
  activities ||--o{ activity_tags : "activity_id"
  activities ||--o{ activity_versions : "activity_id"
  activities ||--o{ assist_board : "activity_id"
  assist_drafts ||--o{ assist_board : "draft_id"
  activities ||--o{ assist_reflections : "activity_id"
  assist_drafts ||--o{ assist_reflections : "draft_id"
  collections ||--o{ c83_collection_members : "collection_id"
  activities ||--o{ c83_comments : "activity_id"
  activities ||--o{ c83_merge : "into_id"
  activities ||--o{ c83_merge : "from_id"
  activities ||--o{ c83_posts : "activity_id"
  activities ||--o{ c83_ratings : "activity_id"
  c83_comments ||--o{ c83_reports : "comment_id"
  activities ||--o{ c83_shares : "activity_id"
  cb_items ||--o{ cb_events : "item_id"
  cb_items ||--o{ cb_kit_items : "item_id"
  cb_kits ||--o{ cb_kit_items : "kit_id"
  cb_items ||--o{ cb_loans : "item_id"
  activities ||--o{ collection_items : "activity_id"
  collections ||--o{ collection_items : "collection_id"
  feature_requests ||--o{ feature_votes : "request_id"
  activities ||--o{ feedback : "activity_id"
  qz_players ||--o{ qz_answers : "player_id"
  qz_games ||--o{ qz_answers : "game_id"
  qz_players ||--o{ qz_fun : "player_id"
  qz_games ||--o{ qz_fun : "game_id"
  qz_leagues ||--o{ qz_games : "league_id"
  qz_games ||--o{ qz_players : "game_id"
  qz_images ||--o{ qz_questions : "image_id"
  qz_leagues ||--o{ qz_results : "league_id"
  qz_games ||--o{ qz_results : "game_id"
  activities ||--o{ ratings : "activity_id"
  activities ||--o{ reactions : "activity_id"
  activities ||--o{ runs : "activity_id"
  activities ||--o{ schedule : "activity_id"
```

## הטבלאות לפי תחום (הקידומת היא השלב שיצר אותן)

### ליבה (12)

- `activities`: id*, title, duration_min, author, instructor, instructor_role, tribe, battalion, age_group, group_size, leading_value, equipment, safety_notes, conclusion_note, active_scouting, energetic_mode, is_seed, status, tags_json, methods_json, stages_json, created_at, updated_at, verified_by, verified_at, verified_note, research_json, owner_id, kind, forked_from
- `activity_versions`: id*, activity_id, snapshot_json, editor, note, saved_at · קשרים: activity_id→activities
- `audit_log`: id*, at, actor, action, details, prev_hash, hash
- `auth_sessions`: id*, user_id, created_at, last_seen_at, ip, user_agent, device, method, revoked_at, new_device · קשרים: user_id→users
- `collections`: id*, owner_id, name, created_at
- `feedback`: id*, activity_id, rating, liked, more, created_at · קשרים: activity_id→activities
- `login_attempts`: key*, count, locked_until, last_at
- `ratings`: id*, activity_id, stars, comment, author, age_used, created_at · קשרים: activity_id→activities
- `runs`: id*, activity_id, user_id, ran_on, group_label, worked, change_next, notes, created_at, engagement, timing · קשרים: activity_id→activities
- `schedule`: id*, user_id, activity_id, title, date, time, duration_min, group_label, note, remind_days, dismissed, created_at, room, gear_json, series_id, series_date, gear_qty_json · קשרים: activity_id→activities, user_id→users
- `settings`: key*, value
- `users`: id*, username, password_hash, role, must_change_pw, created_at, display_name, style_json, disabled, email, phone, email_verified_at, phone_verified_at, totp_secret, totp_enabled, totp_last_step, backup_codes, email_otp_enabled, staff_role, last_login_at, terms_accepted_at, terms_version, password_changed_at, pending_approval, invite_id, expires_at, tribe_role, lead_grades_json, suspended_until, suspend_reason, reviewed_at

### access (1)

- `access_log`: id*, at, kind, user_id, username, ip, ip_hash, country, user_agent, device, page, flag, note

### activity (3)

- `activity_collaborators`: activity_id*, user_id*, added_by, added_at · קשרים: user_id→users, activity_id→activities
- `activity_notes`: id*, activity_id, user_id, author_name, body, created_at · קשרים: activity_id→activities
- `activity_tags`: user_id*, activity_id*, tag* · קשרים: activity_id→activities, user_id→users

### assist (6)

- `assist_board`: id*, user_id, grade, week, title, value, status, note, draft_id, activity_id, updated_at · קשרים: activity_id→activities, draft_id→assist_drafts, user_id→users
- `assist_comments`: id*, draft_id, author_name, quote, body, resolved, created_at · קשרים: draft_id→assist_drafts
- `assist_draft_versions`: id*, draft_id, text, note, saved_at · קשרים: draft_id→assist_drafts
- `assist_drafts`: id*, owner_id, title, text, age_group, share_token, created_at, updated_at, share_expires_at · קשרים: owner_id→users
- `assist_groups`: id*, user_id, name, size, traits_json, created_at · קשרים: user_id→users
- `assist_reflections`: id*, user_id, draft_id, activity_id, ran_on, group_label, body, parsed_json, created_at · קשרים: activity_id→activities, draft_id→assist_drafts, user_id→users

### bug (1)

- `bug_reports`: id*, user_id, username, page, text, device, status, created_at · קשרים: user_id→users

### c83 (9)

- `c83_collection_members`: collection_id*, user_id*, can_edit, added_at · קשרים: user_id→users, collection_id→collections
- `c83_comments`: id*, activity_id, user_id, text, hidden, hidden_by, created_at · קשרים: user_id→users, activity_id→activities
- `c83_follows`: user_id*, kind*, target*, created_at · קשרים: user_id→users
- `c83_merge`: id*, from_id, into_id, user_id, reason, status, decided_by, decided_at, created_at · קשרים: user_id→users, into_id→activities, from_id→activities
- `c83_posts`: activity_id*, user_id, status, sensitive_json, note, decided_by, published_at · קשרים: user_id→users, activity_id→activities
- `c83_profiles`: user_id*, nick, bio, created_at · קשרים: user_id→users
- `c83_ratings`: activity_id*, user_id*, stars, updated_at · קשרים: user_id→users, activity_id→activities
- `c83_reports`: comment_id*, user_id*, reason, created_at · קשרים: user_id→users, comment_id→c83_comments
- `c83_shares`: id*, activity_id, user_id, token, status, decided_by, decided_at, created_at · קשרים: user_id→users, activity_id→activities

### cal (5)

- `cal_blocks`: id*, user_id, date_from, date_to, label, kind, created_by, created_at · קשרים: user_id→users
- `cal_links`: id*, user_id, kind, token_hash, label, created_at, expires_at, revoked_at, last_used_at, note · קשרים: user_id→users
- `cal_notes`: id*, user_id, date, text, created_at · קשרים: user_id→users
- `cal_prefs`: user_id*, remind24, wa24, updated_at · קשרים: user_id→users
- `cal_targets`: user_id*, dim*, key*, target · קשרים: user_id→users

### cb (10)

- `cb_alerts_sent`: key*, at
- `cb_checklists`: id*, user_id, name, date_from, date_to, items_json, created_at, updated_at · קשרים: user_id→users
- `cb_events`: id*, item_id, user_id, type, delta, qty_after, damaged_after, note, at · קשרים: user_id→users, item_id→cb_items
- `cb_field_batches`: batch_id*, user_id, result_json, created_at · קשרים: user_id→users
- `cb_items`: id*, scope, owner_id, created_by, name, group_id, qty, qty_damaged, min_qty, unit, price, location, note, expires_at, consumable, archived, rev, low_notified, created_at, updated_at · קשרים: created_by→users, owner_id→users
- `cb_kit_items`: kit_id*, item_id*, qty · קשרים: item_id→cb_items, kit_id→cb_kits
- `cb_kits`: id*, scope, owner_id, name, note, last_checked_at, last_checked_by, last_ok, created_at · קשרים: owner_id→users
- `cb_loans`: id*, item_id, user_id, borrower, qty, returned_qty, damaged_qty, lost_qty, taken_at, due_at, returned_at, note · קשרים: user_id→users, item_id→cb_items
- `cb_photos`: item_id*, mime, data, updated_at · קשרים: item_id→cb_items
- `cb_roles`: user_id*, role, set_by, updated_at · קשרים: user_id→users

### chat (2)

- `chat_followups`: id*, user_id, alias, note, due, done, created_at · קשרים: user_id→users
- `chat_saved`: id*, user_id, title, mode, summary_json, created_at, expires_at · קשרים: user_id→users

### client (1)

- `client_errors`: id*, sig, message, stack, page, ua, user_id, created_at

### collection (1)

- `collection_items`: collection_id*, activity_id*, added_at · קשרים: activity_id→activities, collection_id→collections

### eagle (1)

- `eagle_unanswered`: id*, key, q, count, first_at, last_at

### email (1)

- `email_queue`: id*, to_addr, subject, html, attempts, next_try_at, status, last_error, created_at

### ext (1)

- `ext_tokens`: id*, user_id, label, token_hash, created_at, last_used_at, expires_at, revoked_at · קשרים: user_id→users

### f78 (3)

- `f78_answers`: id*, form_id, child_name, parent_name, phone, pickup_name, created_at · קשרים: form_id→f78_forms
- `f78_forms`: id*, owner_id, token, title, place, statement, event_date, keep_days, delete_on, closed, created_at · קשרים: owner_id→users
- `f78_locs`: token*, owner_id, lat, lon, label, created_at, updated_at, expires_at · קשרים: owner_id→users

### feature (4)

- `feature_feedback`: id*, feature, vote, comment, username, created_at
- `feature_flags`: key*, enabled, percent, note, updated_at
- `feature_requests`: id*, user_id, title, status, created_at · קשרים: user_id→users
- `feature_votes`: request_id*, user_id* · קשרים: user_id→users, request_id→feature_requests

### field (1)

- `field_rooms`: code*, activity_id, owner_id, created_at, touched_at, idx, running, remaining, state_at

### ins81 (2)

- `ins81_goals`: id*, user_id, title, value, target, manual_done, due, archived, created_at, updated_at · קשרים: user_id→users
- `ins81_reports`: id*, user_id, scope, month, body, status, approved_at, created_at, updated_at · קשרים: user_id→users

### ip (1)

- `ip_blocks`: id*, target, note, created_by, created_at, expires_at

### learn96 (3)

- `learn96_helpful`: id*, key, helpful, note, created_at
- `learn96_state`: user_id*, key*, value, updated_at · קשרים: user_id→users
- `learn96_unanswered`: q*, n, first_at, last_at

### my (1)

- `my_stories`: id*, user_id, title, value, age, parts_json, body, opening, closing, approved, versions_json, created_at, updated_at · קשרים: user_id→users

### n84 (4)

- `n84_answers`: id*, key, q, answer, links_json, active, hits, created_by, created_at, updated_at
- `n84_cache`: key*, answer, provider, hits, created_at
- `n84_feedback`: id*, key, q, topic, source, vote, voter, created_at
- `n84_usage`: day*, user_id*, local, cache, ai

### nps (1)

- `nps_responses`: id*, user_id, score, comment, dismissed, created_at · קשרים: user_id→users

### ops93 (1)

- `ops93_migrations`: version*, applied_at, build

### p92 (3)

- `p92_consents`: id*, user_id, kind, version, at · קשרים: user_id→users
- `p92_photo_consents`: id*, owner_id, child_alias, parent_name, answer, scope, signed_on, expires_on, created_at · קשרים: owner_id→users
- `p92_prefs`: user_id*, strict, no_telemetry, delete_after, updated_at · קשרים: user_id→users

### page (1)

- `page_counts`: day*, page*, n

### parent (1)

- `parent_drafts`: id*, user_id, month, group_label, text, status, created_at, updated_at, approved_at · קשרים: user_id→users

### pilot (1)

- `pilot_surveys`: user_id*, ease, missing, would_use, created_at · קשרים: user_id→users

### qz (9)

- `qz_answers`: game_id*, player_id*, qi*, answer, ms, correct, points · קשרים: player_id→qz_players, game_id→qz_games
- `qz_fun`: game_id*, player_id*, rating · קשרים: player_id→qz_players, game_id→qz_games
- `qz_games`: id*, owner_id, code, title, mode, team_scoring, teams, team_pass, questions, state, qi, q_started_at, q_ends_at, v, max_players, league_id, created_at, touched_at, ended_at · קשרים: league_id→qz_leagues, owner_id→users
- `qz_images`: id*, owner_id, token, mime, data, created_at · קשרים: owner_id→users
- `qz_leagues`: id*, owner_id, name, season_start, season_end, created_at · קשרים: owner_id→users
- `qz_players`: id*, game_id, token, nick, team, score, joined_at, seen_at · קשרים: game_id→qz_games
- `qz_questions`: id*, owner_id, kind, topic, age_band, prompt, options, answer, secs, explain, image_id, image_url, source, created_at, updated_at · קשרים: image_id→qz_images, owner_id→users
- `qz_results`: game_id*, league_id, team_name*, points, players, correct, answered, ended_day · קשרים: league_id→qz_leagues, game_id→qz_games
- `qz_sets`: id*, owner_id, title, question_ids, created_at, updated_at · קשרים: owner_id→users

### s85 (3)

- `s85_idem`: owner*, key*, scope, status, body, created_at
- `s85_push`: id*, user_id, endpoint, hours_before, created_at, last_ok_at, last_msg, fails · קשרים: user_id→users
- `s85_push_sent`: user_id*, schedule_id*, sent_at

### saved (1)

- `saved_searches`: id*, user_id, name, qs, last_seen_at, created_at · קשרים: user_id→users

### schedule (2)

- `schedule_guides`: schedule_id*, user_id*, status, note, assigned_by, responded_at, created_at · קשרים: assigned_by→users, user_id→users, schedule_id→schedule
- `schedule_series`: id*, user_id, activity_id, title, start_date, until_date, every_weeks, time, duration_min, group_label, note, remind_days, room, gear_json, skips_json, created_at, gear_qty_json · קשרים: activity_id→activities, user_id→users

### sec91 (1)

- `sec91_refresh`: id*, sid, user_id, token_hash, created_at, used_at, expires_at · קשרים: user_id→users

### story (1)

- `story_memories`: id*, user_id, kind, title, body, value, tags, place, year, consent, created_at, updated_at · קשרים: user_id→users

### style (1)

- `style_profiles`: id*, user_id, name, fp_json, card, created_at · קשרים: user_id→users

### system (1)

- `system_samples`: day*, db_bytes, users, activities, write_docs

### t82 (2)

- `t82_requests`: id*, user_id, kind, tribe_role, grades_json, reason, status, decided_by, decided_at, note, created_at · קשרים: user_id→users
- `t82_usage`: user_id*, day*, kind*, n · קשרים: user_id→users

### t97 (11)

- `t97_activities`: team_id*, activity_id*, shared_by, tags_json, status, review_note, reviewer_id, shared_at, submitted_at, reviewed_at · קשרים: shared_by→users, activity_id→activities, team_id→t97_teams
- `t97_attendance`: team_id*, date*, user_id* · קשרים: user_id→users, team_id→t97_teams
- `t97_comments`: id*, team_id, activity_id, parent_id, author_id, body, resolved, created_at · קשרים: author_id→users, team_id→t97_teams
- `t97_invites`: token_hash*, team_id, role, created_by, expires_at, used_at, used_by · קשרים: created_by→users, team_id→t97_teams
- `t97_locks`: team_id*, activity_id*, user_id, expires_at · קשרים: user_id→users
- `t97_log`: id*, team_id, actor_id, action, detail, at · קשרים: team_id→t97_teams
- `t97_members`: team_id*, user_id*, role, joined_at · קשרים: user_id→users, team_id→t97_teams
- `t97_schedule`: id*, team_id, activity_id, title, user_id, date, created_at · קשרים: user_id→users, team_id→t97_teams
- `t97_tasks`: id*, team_id, title, status, assignee_id, due, created_by, created_at, updated_at · קשרים: created_by→users, assignee_id→users, team_id→t97_teams
- `t97_teams`: id*, name, kind, created_by, created_at · קשרים: created_by→users
- `t97_year`: team_id*, items_json · קשרים: team_id→t97_teams

### team (1)

- `team_events`: id*, user_id, leader, title, date, age_group, doc_id, note, created_at · קשרים: user_id→users

### topic (2)

- `topic_requests`: id*, user_id, text, status, activity_id, created_at, claimed_by, claimed_at · קשרים: user_id→users
- `topic_votes`: request_id*, user_id* · קשרים: user_id→users, request_id→topic_requests

### user (2)

- `user_comfort`: user_id*, json, updated_at · קשרים: user_id→users
- `user_prices`: user_id*, prices_json · קשרים: user_id→users

### verify (1)

- `verify_codes`: id*, user_id, kind, target, code_hash, expires_at, attempts, used_at, created_at · קשרים: user_id→users

### wa (14)

- `wa_bridges`: id*, name, token_hash, created_by, created_at, last_seen_at, last_state, phone_hint, version, revoked_at
- `wa_contacts`: id*, kind, name, wa_id, battalion, role, audience, user_id, opted_out, bot_allowed, note, created_at, updated_at · קשרים: user_id→users
- `wa_drafts`: id*, kind, week_start, title, body, status, auto, created_by, created_at, updated_at, approved_at, sent_at
- `wa_emails`: id*, email, name, token, opted_out, created_at
- `wa_events`: key*, title, created_by, created_at, kind
- `wa_inbox`: id*, msg_id, at, contact_id, is_group, text, handled · קשרים: contact_id→wa_contacts
- `wa_jobs`: id*, contact_id, wa_id, contact_name, body, status, priority, run_at, attempts, max_attempts, lease_until, bridge_id, error, source, rule_id, event_key, event_title, expects_rsvp, dedupe_key, created_by, created_at, sent_at, urgent · קשרים: contact_id→wa_contacts
- `wa_links`: code*, url, created_by, created_at
- `wa_log`: id*, at, job_id, contact_name, wa_hint, status, detail, source
- `wa_newsletters`: id*, subject, hash, recipients, created_by, created_at
- `wa_rsvp`: event_key*, contact_id*, answer, at, via · קשרים: contact_id→wa_contacts
- `wa_rules`: id*, name, kind, enabled, config, last_run_at, created_by, created_at
- `wa_settings`: key*, value
- `wa_templates`: id*, name, category, body, created_at, updated_at

### web (1)

- `web_vitals`: id*, metric, value, page, at

### write (12)

- `write_attendance`: doc_id*, owner_id, names_json, present_json, updated_at · קשרים: owner_id→users, doc_id→write_docs
- `write_comments`: id*, doc_id, block_id, author, text, resolved, created_at · קשרים: doc_id→write_docs
- `write_doc_editors`: doc_id*, user_id*, added_by, added_at · קשרים: user_id→users, doc_id→write_docs
- `write_docs`: id*, owner_id, title, meta_json, blocks_json, rev, words, created_at, updated_at · קשרים: owner_id→users
- `write_method_prefs`: user_id*, method*, weight · קשרים: user_id→users
- `write_question_bank`: id*, user_id, text, uses, created_at · קשרים: user_id→users
- `write_shares`: token*, doc_id, created_at, expires_at · קשרים: doc_id→write_docs
- `write_snippets`: id*, owner_id, name, text, created_at · קשרים: owner_id→users
- `write_trash`: id*, owner_id, title, meta_json, blocks_json, words, deleted_at · קשרים: owner_id→users
- `write_tribe_methods`: id*, name, category, line, steps_json, created_by, created_at
- `write_tribe_templates`: id*, title, meta_json, blocks_json, created_by, created_at
- `write_versions`: id*, doc_id, title, meta_json, blocks_json, words, note, saved_at · קשרים: doc_id→write_docs

### x90 (4)

- `x90_deliveries`: id*, hook_id, event, status, error, attempt, at · קשרים: hook_id→x90_hooks
- `x90_hooks`: id*, user_id, url, events, secret, created_at, disabled_at, fails · קשרים: user_id→users
- `x90_links`: code*, path, user_id, hits, created_at
- `x90_tokens`: id*, user_id, label, token_hash, prefix, created_at, last_used_at, revoked_at · קשרים: user_id→users

### אחר (6)

- `announcements`: id*, text, author, active, created_at, target, starts_at, ends_at
- `flags`: id*, activity_id, reason, note, reporter_id, status, resolution, resolved_by, resolved_at, created_at · קשרים: activity_id→activities
- `invites`: id*, label, code_hash, hint, max_uses, uses, expires_at, created_by, created_at, revoked_at, tribe_role, grades_json
- `notifications`: id*, user_id, kind, text, link, read, created_at · קשרים: user_id→users
- `reactions`: user_id*, activity_id*, emoji*, created_at · קשרים: activity_id→activities, user_id→users
- `sessions`: key*, ip, user_agent, first_seen, last_seen, username

`*` = מפתח ראשי.
