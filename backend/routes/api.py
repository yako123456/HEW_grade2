from flask import Blueprint, send_from_directory, jsonify, request
import os
from pathlib import Path
from flask import session

api_bp = Blueprint('api', __name__, url_prefix='/api')

# DataBase フォルダへの絶対パス（実行時のカレントディレクトリに依存しない）
_db_root = Path(__file__).resolve().parent.parent.parent
db_path = str(_db_root / 'DataBase')

from utils.db import get_db, query_db
from utils.auth import get_current_user_id

SOUND_BANK_CATEGORY_DIRS = {
    'drums': 'sound_bank/drums',
    'guitar': 'sound_bank/guitar',
    'piano': 'sound_bank/piano',
    'bass': 'sound_bank/bass',
    'vocal': 'sound_bank/vocal',
    'fx': 'sound_bank/fx',
    'melody': 'sound_bank/melody',
    'other': 'sound_bank/other',
}

AUDIO_EXTENSIONS = {
    '.wav': 'wav',
    '.mp3': 'mp3',
    '.flac': 'flac',
    '.ogg': 'ogg',
    '.m4a': 'm4a',
}


def _normalize_audio_category(raw_category):
    category = (raw_category or '').strip().lower()
    if category in ('drum', 'drums'):
        return 'drums'
    if category in ('vocals', 'voice', 'vocal'):
        return 'vocal'
    if category in SOUND_BANK_CATEGORY_DIRS:
        return category
    return 'other'


def _get_valid_current_user_id():
    user_id = get_current_user_id()
    if not user_id:
        return None

    user = query_db(
        "SELECT user_id FROM user WHERE user_id = ?",
        (user_id,),
        one=True
    )
    if not user:
        session.pop('user_id', None)
        session.pop('username', None)
        return None

    return user_id


def _migrate_sound_bank_paths(user_id):
    """既存の trial_samples パスを sound_bank に移行する。"""
    if not user_id:
        return
    db = get_db()
    try:
        db.execute(
            """UPDATE audio_files
               SET file_path = REPLACE(file_path, 'trial_samples/', 'sound_bank/')
               WHERE user_id = ? AND file_path LIKE 'trial_samples/%'""",
            (user_id,)
        )
        db.commit()
    except Exception:
        pass


def _sync_sound_bank_to_audio_files(user_id):
    """DataBase/sound_bank 配下の音源を audio_files に同期する。"""
    if not user_id:
        return

    db = get_db()
    try:
        cur = db.execute(
            "SELECT file_path FROM audio_files WHERE user_id = ?",
            (user_id,)
        )
        existing_rows = cur.fetchall()
        cur.close()
    except Exception:
        existing_rows = []

    existing_paths = set()
    for row in (existing_rows or []):
        try:
            existing_paths.add((row['file_path'] or '').replace('\\', '/'))
        except Exception:
            continue

    insert_rows = []

    for category, rel_dir in SOUND_BANK_CATEGORY_DIRS.items():
        abs_dir = Path(db_path) / rel_dir
        if not abs_dir.exists() or not abs_dir.is_dir():
            continue

        for p in abs_dir.iterdir():
            if not p.is_file():
                continue
            if p.name.startswith('.'):
                continue

            ext = p.suffix.lower()
            if ext not in AUDIO_EXTENSIONS:
                continue

            rel_path = f"{rel_dir}/{p.name}".replace('\\', '/')
            if rel_path in existing_paths:
                continue

            title = p.stem.replace('_', ' ').strip() or p.stem
            try:
                file_size = p.stat().st_size
            except OSError:
                file_size = None

            insert_rows.append((
                user_id,
                p.name,
                p.name,
                rel_path,
                AUDIO_EXTENSIONS[ext],
                file_size,
                category,
                title,
            ))
            existing_paths.add(rel_path)

    if not insert_rows:
        return

    try:
        db.executemany(
            """INSERT INTO audio_files
               (user_id, filename, original_filename, file_path, file_type, file_size, category, title, price, is_for_sale)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)""",
            insert_rows
        )
        db.commit()
    except Exception:
        # 同期失敗は致命ではないので、一覧取得は継続する
        pass


@api_bp.route('/jacket/<path:filename>')
def get_jacket(filename):
    """DataBase/jackets フォルダから画像ファイルを提供"""
    jackets_path = os.path.join(db_path, 'jackets')
    actual_filename = os.path.basename(filename)
    return send_from_directory(jackets_path, actual_filename)


@api_bp.route('/track/<path:filename>')
def get_track(filename):
    """DataBase/tracks フォルダからオーディオファイルを提供"""
    tracks_path = os.path.join(db_path, 'tracks')
    actual_filename = os.path.basename(filename)
    return send_from_directory(tracks_path, actual_filename)


@api_bp.route('/comments/<int:track_id>', methods=['GET', 'POST'])
def post_comment(track_id):
    """トラックコメントの取得/投稿"""
    track = query_db(
        "SELECT track_id FROM track WHERE track_id = ?",
        (track_id,),
        one=True
    )
    if not track:
        return jsonify({'success': False, 'message': '対象の楽曲が見つかりません'}), 404

    if request.method == 'GET':
        comments = query_db(
            """
            SELECT c.comment_id, c.user_id, c.content, c.created_at, u.username
            FROM comment c
            JOIN user u ON c.user_id = u.user_id
            WHERE c.track_id = ?
            ORDER BY c.created_at DESC
            """,
            (track_id,)
        )
        return jsonify([{
            'comment_id': c['comment_id'],
            'user_id': c['user_id'],
            'username': c['username'],
            'content': c['content'],
            'created_at': c['created_at']
        } for c in comments]), 200

    user_id = _get_valid_current_user_id()
    if not user_id:
        return jsonify({'success': False, 'message': 'セッションが無効です。再ログインしてください'}), 401

    body = request.get_json(silent=True) or {}
    content = str(body.get('content', '')).strip()
    if not content:
        return jsonify({'success': False, 'message': 'コメントを入力してください'}), 400
    if len(content) > 500:
        return jsonify({'success': False, 'message': 'コメントは500文字以内で入力してください'}), 400

    db = get_db()
    try:
        cur = db.execute(
            """
            INSERT INTO comment (user_id, track_id, content, created_at)
            VALUES (?, ?, ?, DATETIME('now'))
            """,
            (user_id, track_id, content)
        )
        comment_id = cur.lastrowid
        db.commit()
    except Exception:
        return jsonify({'success': False, 'message': 'コメントの保存に失敗しました'}), 500

    posted = query_db(
        """
        SELECT c.comment_id, c.user_id, c.content, c.created_at, u.username
        FROM comment c
        JOIN user u ON c.user_id = u.user_id
        WHERE c.comment_id = ?
        """,
        (comment_id,),
        one=True
    )

    if not posted:
        return jsonify({'success': False, 'message': 'コメントの取得に失敗しました'}), 500

    return jsonify({
        'success': True,
        'comment_id': posted['comment_id'],
        'user_id': posted['user_id'],
        'username': posted['username'],
        'content': posted['content'],
        'created_at': posted['created_at']
    }), 201


def _delete_comment_internal(track_id, comment_id):
    """トラックコメントの削除（投稿者本人のみ）"""
    user_id = _get_valid_current_user_id()
    if not user_id:
        return jsonify({'success': False, 'message': 'セッションが無効です。再ログインしてください'}), 401

    target = query_db(
        """
        SELECT comment_id, user_id, track_id
        FROM comment
        WHERE comment_id = ?
        """,
        (comment_id,),
        one=True
    )
    if not target:
        return jsonify({'success': False, 'message': 'コメントが見つかりません'}), 404

    if int(target['track_id']) != int(track_id):
        return jsonify({'success': False, 'message': '不正なリクエストです'}), 400

    if int(target['user_id']) != int(user_id):
        return jsonify({'success': False, 'message': 'このコメントを削除する権限がありません'}), 403

    db = get_db()
    try:
        db.execute(
            "DELETE FROM comment WHERE comment_id = ?",
            (comment_id,)
        )
        db.commit()
    except Exception:
        return jsonify({'success': False, 'message': 'コメントの削除に失敗しました'}), 500

    return jsonify({'success': True}), 200


@api_bp.route('/comments/<int:track_id>/<int:comment_id>', methods=['DELETE'])
def delete_comment(track_id, comment_id):
    return _delete_comment_internal(track_id, comment_id)


@api_bp.route('/comments/<int:track_id>/<int:comment_id>/delete', methods=['POST'])
def delete_comment_post(track_id, comment_id):
    return _delete_comment_internal(track_id, comment_id)


def _sanitize_download_filename(title):
    """ダウンロード用の安全なファイル名に変換（曲タイトル → ファイル名）"""
    if not title or not str(title).strip():
        return "track"
    s = str(title).strip()
    invalid = r'\/:*?"<>|'
    for c in invalid:
        s = s.replace(c, '_')
    s = s[:200].rstrip('. ') or "track"
    return s + ".wav" if not s.lower().endswith('.wav') else s


@api_bp.route('/track_full/<int:track_id>')
def track_full(track_id):
    """フル音源の配信・ダウンロード（所有者または購入者のみ）"""
    user_id = get_current_user_id()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401

    row = query_db(
        "SELECT track_id, user_id, file_path, preview_path, title FROM track WHERE track_id = ?",
        (track_id,),
        one=True
    )
    if not row:
        return jsonify({'error': 'Not found'}), 404
    row = dict(row)
    if not row.get('file_path') or '..' in row['file_path']:
        return jsonify({'error': 'Not found'}), 404

    is_owner = row['user_id'] == user_id
    if not is_owner:
        purchase = query_db(
            "SELECT 1 FROM purchase WHERE user_id = ? AND track_id = ?",
            (user_id, track_id),
            one=True
        )
        if not purchase:
            return jsonify({'error': 'Forbidden'}), 403

    # フル音源を返す：file_path が _preview.wav のときは同じベースの .wav を優先して使用
    file_path = row['file_path']
    preview_path = (row.get('preview_path') or '').strip()
    if file_path.endswith('_preview.wav'):
        full_path_rel = file_path.replace('_preview.wav', '.wav')
        full_path_abs = os.path.join(db_path, full_path_rel)
        if os.path.isfile(full_path_abs):
            file_path = full_path_rel
    elif preview_path.endswith('_preview.wav') and preview_path != file_path:
        # DB の file_path がフル・preview_path がプレビューなら file_path をそのまま使用
        pass
    parent = os.path.dirname(file_path)
    filename = os.path.basename(file_path)
    directory = os.path.join(db_path, parent) if parent else db_path

    as_attachment = request.args.get('download') == '1'
    download_name = _sanitize_download_filename(row.get('title')) if as_attachment else None
    resp = send_from_directory(
        directory, filename,
        mimetype='audio/wav',
        as_attachment=as_attachment,
        download_name=download_name
    )
    if as_attachment:
        resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate'
        resp.headers['Pragma'] = 'no-cache'
    return resp


# ============ DAW オーディオ API ============

def _ensure_purchased_in_audio_files(user_id):
    """購入済みで audio_files に未登録の曲を追加（過去購入分の同期）。楽曲制作で使うために必須。"""
    db = get_db()
    cur = db.execute(
        """SELECT p.track_id, t.file_path, t.title FROM purchase p
           JOIN track t ON t.track_id = p.track_id WHERE p.user_id = ?""",
        (user_id,)
    )
    purchased = cur.fetchall()
    cur.close()
    for r in (purchased or []):
        # Row はキーでアクセス可能（カラム名は file_path, title, track_id）
        try:
            file_path = r['file_path'] if r['file_path'] else ''
        except (KeyError, TypeError):
            file_path = ''
        if not file_path or '..' in file_path:
            continue
        cur2 = db.execute(
            "SELECT id FROM audio_files WHERE user_id = ? AND file_path = ?",
            (user_id, file_path)
        )
        existing = cur2.fetchone()
        cur2.close()
        if existing:
            continue
        fn = file_path.split('/')[-1] if '/' in file_path else file_path
        fn = fn or 'track.wav'
        try:
            title = (r['title'] or fn).strip() or 'Purchased'
        except (KeyError, TypeError):
            title = 'Purchased'
        try:
            db.execute(
                """INSERT INTO audio_files (user_id, filename, original_filename, file_path, file_type, category, title, price, is_for_sale)
                   VALUES (?, ?, ?, ?, 'wav', 'purchased', ?, 0, 0)""",
                (user_id, fn, fn, file_path, title)
            )
        except Exception:
            pass
    try:
        db.commit()
    except Exception:
        pass


@api_bp.route('/audio', methods=['GET'])
def get_audio_files():
    """オーディオファイル一覧（自分の購入曲・アップロードのみ。デフォルトサンプルは廃止）"""
    category = request.args.get('category', 'all')
    user_id = get_current_user_id()
    if user_id:
        _ensure_purchased_in_audio_files(user_id)
        _migrate_sound_bank_paths(user_id)
        _sync_sound_bank_to_audio_files(user_id)
    try:
        if user_id:
            # 自分のファイルのみ。user_id=1 の id 1-24（旧デフォルトサンプル）は返さない
            rows = query_db(
                """SELECT id, user_id, title, original_filename, file_path, duration, category
                   FROM audio_files WHERE user_id = ? AND (user_id != 1 OR id > 24) ORDER BY id""",
                (user_id,)
            )
        else:
            rows = []
    except Exception:
        rows = []
    out = []
    for r in (rows or []):
        row = dict(r)
        out.append({
            'id': row['id'],
            'title': row['title'] or row['original_filename'],
            'name': row['title'] or row['original_filename'],
            'original_filename': row['original_filename'],
            'duration': row['duration'] or 0,
            'category': row['category'] or 'other',
            'filename': row['original_filename'],
        })
    if category != 'all':
        out = [f for f in out if (f.get('category') or '').lower() == category.lower()]
    return jsonify(out)


@api_bp.route('/audio/<int:audio_id>', methods=['GET', 'DELETE'])
def get_audio_file(audio_id):
    """オーディオファイル取得/削除（DAW用）。"""
    if request.method == 'DELETE':
        user_id = get_current_user_id()
        if not user_id:
            return jsonify({'error': 'Login required'}), 401
        try:
            row = query_db(
                "SELECT id, user_id, file_path, category FROM audio_files WHERE id = ?",
                (audio_id,),
                one=True
            )
        except Exception:
            row = None
        if not row:
            return jsonify({'error': 'Not found'}), 404

        row = dict(row)
        if row.get('user_id') != user_id:
            return jsonify({'error': 'Forbidden'}), 403

        if (row.get('category') or '').lower() == 'purchased':
            return jsonify({'error': '購入済み音源はライブラリから削除できません'}), 400

        db = get_db()
        try:
            cur = db.execute(
                "SELECT COUNT(*) AS cnt FROM project_tracks WHERE audio_file_id = ?",
                (audio_id,)
            )
            clip_count_row = cur.fetchone()
            cur.close()
            deleted_clips = int(clip_count_row['cnt']) if clip_count_row else 0
        except Exception:
            deleted_clips = 0

        try:
            db.execute(
                "DELETE FROM audio_files WHERE id = ? AND user_id = ?",
                (audio_id, user_id)
            )
            db.commit()
        except Exception as e:
            return jsonify({'error': f'削除に失敗しました: {e}'}), 500

        file_path = (row.get('file_path') or '').replace('\\', '/')
        should_delete_file = False
        if file_path.startswith('sound_bank/'):
            should_delete_file = True
        elif file_path.startswith('tracks/') and os.path.basename(file_path).startswith(f'uploaded_{user_id}_'):
            should_delete_file = True

        removed_file = False
        if should_delete_file and '..' not in file_path:
            abs_db_path = os.path.abspath(db_path)
            target = os.path.abspath(os.path.join(db_path, file_path))
            if target.startswith(abs_db_path):
                try:
                    if os.path.isfile(target):
                        os.remove(target)
                        removed_file = True
                except Exception:
                    pass

        return jsonify({
            'status': 'deleted',
            'id': audio_id,
            'deleted_clips': deleted_clips,
            'removed_file': removed_file,
        })

    """オーディオファイルをバイナリで返す（GET）。自分の audio_files のみ取得可。"""
    try:
        row = query_db(
            "SELECT id, user_id, file_path FROM audio_files WHERE id = ?",
            (audio_id,),
            one=True
        )
    except Exception:
        row = None
    if row:
        row = dict(row)
        user_id = get_current_user_id()
        if row.get('user_id') and row['user_id'] != 1:
            if not user_id or row['user_id'] != user_id:
                return jsonify({'error': 'Forbidden'}), 403
        file_path = row['file_path']
        if not file_path or '..' in file_path:
            return jsonify({'error': 'Invalid path'}), 400
        directory = db_path
        filename = os.path.basename(file_path)
        parent = os.path.dirname(file_path)
        if parent:
            directory = os.path.join(db_path, parent)
        mimetype = 'audio/mpeg' if filename.lower().endswith('.mp3') else 'audio/wav'
        return send_from_directory(directory, filename, mimetype=mimetype, as_attachment=False)
    return jsonify({'error': 'Not found'}), 404


@api_bp.route('/audio/upload', methods=['POST'])
def upload_audio():
    """オーディオアップロード：ファイルを保存し audio_files に登録して楽曲制作で使えるようにする"""
    from datetime import datetime
    from werkzeug.utils import secure_filename

    user_id = get_current_user_id()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401

    f = request.files.get('file')
    if not f or f.filename == '':
        return jsonify({'error': 'ファイルを選択してください'}), 400

    raw = secure_filename(f.filename) or 'audio'
    ext = os.path.splitext(raw)[1].lower()
    if ext not in ('.wav', '.mp3'):
        return jsonify({'error': 'WAV または MP3 を選択してください'}), 400

    title = (request.form.get('title') or '').strip() or os.path.splitext(raw)[0] or 'Uploaded'
    category = _normalize_audio_category(request.form.get('category'))
    ts = datetime.now().strftime('%Y%m%d%H%M%S')
    base_name = f'uploaded_{user_id}_{ts}{ext}'
    category_dir = SOUND_BANK_CATEGORY_DIRS.get(category, SOUND_BANK_CATEGORY_DIRS['other'])
    tracks_dir = os.path.join(db_path, category_dir)
    os.makedirs(tracks_dir, exist_ok=True)
    full_path = os.path.join(tracks_dir, base_name)
    file_path_rel = f'{category_dir}/{base_name}'

    try:
        f.save(full_path)
    except Exception as e:
        return jsonify({'error': f'保存に失敗しました: {e}'}), 500

    db = get_db()
    try:
        db.execute(
            """INSERT INTO audio_files (user_id, filename, original_filename, file_path, file_type, category, title, price, is_for_sale)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)""",
            (user_id, base_name, raw, file_path_rel, ext.lstrip('.'), category, title)
        )
        db.commit()
        cur = db.execute("SELECT last_insert_rowid()")
        new_id = cur.fetchone()[0]
        cur.close()
    except Exception as e:
        try:
            os.remove(full_path)
        except Exception:
            pass
        return jsonify({'error': f'DB登録に失敗しました: {e}'}), 500

    return jsonify({'id': new_id, 'name': title, 'title': title}), 201


@api_bp.route('/audio/defaults', methods=['GET', 'POST'])
def get_default_samples():
    """自分のオーディオファイル先頭数件（デフォルトサンプルは廃止のため自分のみ）"""
    user_id = get_current_user_id()
    if not user_id:
        return jsonify([])
    _migrate_sound_bank_paths(user_id)
    _sync_sound_bank_to_audio_files(user_id)
    rows = query_db(
        "SELECT id, title, original_filename, duration, category FROM audio_files WHERE user_id = ? ORDER BY id LIMIT 12",
        (user_id,)
    )
    out = [{'id': r['id'], 'name': r['title'] or r['original_filename'], 'title': r['title'] or r['original_filename'], 'category': r['category'] or 'other', 'duration': r['duration'] or 0} for r in (rows or [])]
    return jsonify(out)


# ============ DAW プロジェクト・トラック・クリップ API ============

def _require_user():
    uid = get_current_user_id()
    if not uid:
        return None
    return uid


def _clip_row_to_json(row, audio_file_info=None):
    """project_tracks の1行 + audio_file 情報をフロント用の clip オブジェクトに変換"""
    c = dict(row)
    out = {
        'id': c['id'],
        'track_id': c['track_id'],
        'audio_file_id': c['audio_file_id'],
        'start_time': float(c['start_time'] or 0),
        'end_time': c['end_time'] if c['end_time'] is not None else None,
        'offset': float(c['offset'] or 0),
        'volume': float(c['volume'] or 1),
        'fade_in': float(c['fade_in'] or 0),
        'fade_out': float(c['fade_out'] or 0),
        'trim_start': float(c['trim_start'] or 0),
        'trim_end': c['trim_end'] if c['trim_end'] is not None else None,
        'audio_file': audio_file_info or {'title': 'Audio', 'duration': 0},
    }
    return out


def _track_with_clips(track_row):
    """1本のトラックとそのクリップをフロント用に整形"""
    track_id = track_row['id']
    clips_rows = query_db(
        """SELECT pt.*, af.title AS af_title, af.duration AS af_duration
           FROM project_tracks pt
           LEFT JOIN audio_files af ON af.id = pt.audio_file_id
           WHERE pt.track_id = ?
           ORDER BY pt.start_time""",
        (track_id,)
    )
    clips = []
    for cr in clips_rows:
        c = dict(cr)
        af = {'title': c.get('af_title') or 'Audio', 'duration': c.get('af_duration') or 0}
        clips.append(_clip_row_to_json(c, af))
    t = dict(track_row)
    return {
        'id': t['id'],
        'project_id': t['project_id'],
        'name': t['name'] or 'Track',
        'order_index': t.get('order_index') or 0,
        'volume': float(t.get('volume') or 1),
        'pan': float(t.get('pan') or 0),
        'is_muted': bool(t.get('is_muted')),
        'is_solo': bool(t.get('is_solo')),
        'clips': clips,
    }


@api_bp.route('/projects', methods=['GET'])
def list_projects():
    """プロジェクト一覧（ログインユーザー分）"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    rows = query_db(
        "SELECT id, name, bpm, duration FROM projects WHERE user_id = ? ORDER BY updated_at DESC",
        (user_id,)
    )
    out = [{'id': r['id'], 'name': r['name'], 'bpm': r['bpm'], 'duration': r['duration']} for r in rows]
    return jsonify(out)


@api_bp.route('/projects', methods=['POST'])
def create_project():
    """プロジェクト新規作成"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    data = request.get_json() or {}
    name = data.get('name', 'Untitled Project')
    bpm = int(data.get('bpm', 120))
    duration = float(data.get('duration', 60))
    db = get_db()
    cur = db.execute(
        "INSERT INTO projects (user_id, name, bpm, duration) VALUES (?, ?, ?, ?)",
        (user_id, name, bpm, duration)
    )
    db.commit()
    pid = cur.lastrowid
    return jsonify({'id': pid, 'name': name, 'bpm': bpm, 'duration': duration, 'tracks': []}), 201


@api_bp.route('/projects/<int:project_id>', methods=['GET'])
def get_project(project_id):
    """プロジェクト1件取得（トラック・クリップ込み）"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    row = query_db(
        "SELECT id, name, bpm, duration FROM projects WHERE id = ? AND user_id = ?",
        (project_id, user_id),
        one=True
    )
    if not row:
        return jsonify({'error': 'Not found'}), 404
    tracks_rows = query_db(
        "SELECT id, project_id, name, order_index, volume, pan, is_muted, is_solo FROM tracks WHERE project_id = ? ORDER BY order_index, id",
        (project_id,)
    )
    tracks = [_track_with_clips(dict(tr)) for tr in tracks_rows]
    return jsonify({
        'id': row['id'],
        'name': row['name'],
        'bpm': row['bpm'],
        'duration': row['duration'],
        'tracks': tracks,
    })


@api_bp.route('/projects/<int:project_id>', methods=['PUT'])
def update_project(project_id):
    """プロジェクト更新"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    exists = query_db(
        "SELECT id FROM projects WHERE id = ? AND user_id = ?",
        (project_id, user_id),
        one=True
    )
    if not exists:
        return jsonify({'error': 'Not found'}), 404
    data = request.get_json() or {}
    name = data.get('name')
    bpm = data.get('bpm')
    duration = data.get('duration')
    updates = []
    args = []
    if name is not None:
        updates.append("name = ?")
        args.append(name)
    if bpm is not None:
        updates.append("bpm = ?")
        args.append(int(bpm))
    if duration is not None:
        updates.append("duration = ?")
        args.append(float(duration))
    if updates:
        args.append(project_id)
        get_db().execute(
            "UPDATE projects SET " + ", ".join(updates) + " WHERE id = ?",
            args
        )
        get_db().commit()
    return jsonify({'id': project_id, 'updated': True}), 200


@api_bp.route('/projects/<int:project_id>', methods=['DELETE'])
def delete_project(project_id):
    """プロジェクト削除"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    exists = query_db(
        "SELECT id FROM projects WHERE id = ? AND user_id = ?",
        (project_id, user_id),
        one=True
    )
    if not exists:
        return jsonify({'error': 'Not found'}), 404
    get_db().execute("DELETE FROM projects WHERE id = ?", (project_id,))
    get_db().commit()
    return jsonify({'deleted': True}), 200


@api_bp.route('/projects/<int:project_id>/tracks', methods=['POST'])
def add_track(project_id):
    """トラック追加"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    proj = query_db(
        "SELECT id FROM projects WHERE id = ? AND user_id = ?",
        (project_id, user_id),
        one=True
    )
    if not proj:
        return jsonify({'error': 'Project not found'}), 404
    data = request.get_json() or {}
    name = data.get('name', 'Track 1')
    db = get_db()
    cur = db.execute(
        "SELECT COALESCE(MAX(order_index), -1) + 1 AS next_idx FROM tracks WHERE project_id = ?",
        (project_id,)
    )
    next_idx = cur.fetchone()[0]
    cur = db.execute(
        "INSERT INTO tracks (project_id, name, order_index, volume, is_muted, is_solo) VALUES (?, ?, ?, 1.0, 0, 0)",
        (project_id, name, next_idx)
    )
    db.commit()
    tid = cur.lastrowid
    return jsonify({
        'id': tid,
        'project_id': project_id,
        'name': name,
        'order_index': next_idx,
        'volume': 1.0,
        'is_muted': False,
        'is_solo': False,
        'clips': [],
    }), 201


@api_bp.route('/tracks/<int:track_id>', methods=['PUT'])
def update_track(track_id):
    """トラック更新"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    row = query_db(
        """SELECT t.id FROM tracks t
           JOIN projects p ON p.id = t.project_id
           WHERE t.id = ? AND p.user_id = ?""",
        (track_id, user_id),
        one=True
    )
    if not row:
        return jsonify({'error': 'Not found'}), 404
    data = request.get_json() or {}
    updates = []
    args = []
    for key in ('name', 'volume', 'pan', 'is_muted', 'is_solo'):
        if key in data:
            updates.append(f"{key} = ?")
            v = data[key]
            if key in ('is_muted', 'is_solo'):
                v = 1 if v else 0
            args.append(v)
    if updates:
        args.append(track_id)
        get_db().execute("UPDATE tracks SET " + ", ".join(updates) + " WHERE id = ?", args)
        get_db().commit()
    return jsonify({'id': track_id, 'updated': True}), 200


@api_bp.route('/tracks/<int:track_id>', methods=['DELETE'])
def delete_track(track_id):
    """トラック削除"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    row = query_db(
        """SELECT t.id FROM tracks t
           JOIN projects p ON p.id = t.project_id
           WHERE t.id = ? AND p.user_id = ?""",
        (track_id, user_id),
        one=True
    )
    if not row:
        return jsonify({'error': 'Not found'}), 404
    get_db().execute("DELETE FROM tracks WHERE id = ?", (track_id,))
    get_db().commit()
    return jsonify({'deleted': True}), 200


@api_bp.route('/tracks/<int:track_id>/clips', methods=['POST'])
def create_clip(track_id):
    """クリップ追加（トラックに音源を配置）"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    row = query_db(
        """SELECT t.id FROM tracks t
           JOIN projects p ON p.id = t.project_id
           WHERE t.id = ? AND p.user_id = ?""",
        (track_id, user_id),
        one=True
    )
    if not row:
        return jsonify({'error': 'Track not found'}), 404
    data = request.get_json() or {}
    audio_file_id = data.get('audio_file_id')
    start_time = float(data.get('start_time', 0))
    if audio_file_id is None:
        return jsonify({'error': 'audio_file_id required'}), 400
    audio_file_id = int(audio_file_id)
    af = query_db("SELECT id, title, duration FROM audio_files WHERE id = ?", (audio_file_id,), one=True)
    if not af:
        return jsonify({'error': 'Audio file not found'}), 400
    db = get_db()
    cur = db.execute(
        """INSERT INTO project_tracks (track_id, audio_file_id, start_time, offset, volume, fade_in, fade_out, trim_start, trim_end)
           VALUES (?, ?, ?, 0, 1.0, 0, 0, 0, NULL)""",
        (track_id, audio_file_id, start_time)
    )
    db.commit()
    clip_id = cur.lastrowid
    af_info = {'title': af['title'] or 'Audio', 'duration': af['duration'] or 0}
    clip = {
        'id': clip_id,
        'track_id': track_id,
        'audio_file_id': audio_file_id,
        'start_time': start_time,
        'end_time': None,
        'offset': 0,
        'volume': 1.0,
        'fade_in': 0,
        'fade_out': 0,
        'trim_start': 0,
        'trim_end': None,
        'audio_file': af_info,
    }
    return jsonify(clip), 201


@api_bp.route('/clips/<int:clip_id>', methods=['PUT'])
def update_clip(clip_id):
    """クリップ更新"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    row = query_db(
        """SELECT pt.id FROM project_tracks pt
           JOIN tracks t ON t.id = pt.track_id
           JOIN projects p ON p.id = t.project_id
           WHERE pt.id = ? AND p.user_id = ?""",
        (clip_id, user_id),
        one=True
    )
    if not row:
        return jsonify({'error': 'Not found'}), 404
    data = request.get_json() or {}
    allowed = ('start_time', 'end_time', 'offset', 'volume', 'fade_in', 'fade_out', 'trim_start', 'trim_end')
    updates = []
    args = []
    for key in allowed:
        if key in data:
            v = data[key]
            if v is None and key in ('end_time', 'trim_end'):
                updates.append(f"{key} = NULL")
            else:
                updates.append(f"{key} = ?")
                args.append(v)
    if updates:
        args.append(clip_id)
        get_db().execute("UPDATE project_tracks SET " + ", ".join(updates) + " WHERE id = ?", args)
        get_db().commit()
    return jsonify({'id': clip_id, 'updated': True}), 200


@api_bp.route('/clips/<int:clip_id>', methods=['DELETE'])
def delete_clip(clip_id):
    """クリップ削除"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    row = query_db(
        """SELECT pt.id FROM project_tracks pt
           JOIN tracks t ON t.id = pt.track_id
           JOIN projects p ON p.id = t.project_id
           WHERE pt.id = ? AND p.user_id = ?""",
        (clip_id, user_id),
        one=True
    )
    if not row:
        return jsonify({'error': 'Not found'}), 404
    get_db().execute("DELETE FROM project_tracks WHERE id = ?", (clip_id,))
    get_db().commit()
    return jsonify({'deleted': True}), 200


# ============ エクスポート・投稿 ============

@api_bp.route('/projects/<int:project_id>/export', methods=['POST'])
def export_project(project_id):
    """プロジェクトをWAVで書き出し（クライアント側で実施するためAPIは成功のみ返す）"""
    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401
    return jsonify({'status': 'exporting', 'project_id': project_id}), 200


def _make_preview_wav(full_path, preview_path, duration_sec=10):
    """WAVファイルの先頭 duration_sec 秒を preview_path に書き出す"""
    import wave
    try:
        with wave.open(full_path, 'rb') as wr:
            ch, sw, fr, nf, _, _ = wr.getparams()
            frames_to_read = min(int(fr * duration_sec), nf)
            data = wr.readframes(frames_to_read)
        with wave.open(preview_path, 'wb') as pw:
            pw.setnchannels(ch)
            pw.setsampwidth(sw)
            pw.setframerate(fr)
            pw.writeframes(data)
        return True
    except Exception:
        return False


@api_bp.route('/projects/<int:project_id>/publish', methods=['POST'])
def publish_project(project_id):
    """プロジェクトをサイトに投稿（音声保存・10秒プレビュー生成・track登録）"""
    from flask import url_for
    from datetime import datetime
    from werkzeug.utils import secure_filename

    user_id = _require_user()
    if not user_id:
        return jsonify({'error': 'Login required'}), 401

    proj = query_db(
        "SELECT id FROM projects WHERE id = ? AND user_id = ?",
        (project_id, user_id),
        one=True
    )
    if not proj:
        return jsonify({'error': 'Project not found'}), 404

    audio_file = request.files.get('audio')
    if not audio_file or audio_file.filename == '':
        return jsonify({'error': '音声ファイルが必要です'}), 400

    title = request.form.get('title', '').strip() or 'Untitled'
    description = request.form.get('description', '').strip() or ''
    try:
        price = float(request.form.get('price', 0))
    except (TypeError, ValueError):
        price = 0.0
    thumbnail_file = request.files.get('thumbnail')

    ts = datetime.now().strftime('%Y%m%d%H%M%S')
    base_name = f'published_{user_id}_{ts}'
    tracks_dir = os.path.join(db_path, 'tracks')
    jackets_dir = os.path.join(db_path, 'jackets')
    os.makedirs(tracks_dir, exist_ok=True)
    os.makedirs(jackets_dir, exist_ok=True)

    full_wav = os.path.join(tracks_dir, f'{base_name}.wav')
    preview_wav = os.path.join(tracks_dir, f'{base_name}_preview.wav')
    file_path_rel = f'tracks/{base_name}.wav'
    preview_path_rel = f'tracks/{base_name}_preview.wav'

    try:
        audio_file.save(full_wav)
    except Exception as e:
        return jsonify({'error': f'音声の保存に失敗しました: {e}'}), 500

    if not _make_preview_wav(full_wav, preview_wav, 10):
        preview_path_rel = file_path_rel

    thumbnail_path_rel = ''
    if thumbnail_file and thumbnail_file.filename:
        ext = os.path.splitext(secure_filename(thumbnail_file.filename))[1] or '.jpg'
        if ext.lower() not in ('.png', '.jpg', '.jpeg', '.gif', '.svg'):
            ext = '.jpg'
        thumb_name = f'{base_name}{ext}'
        thumb_path = os.path.join(jackets_dir, thumb_name)
        try:
            thumbnail_file.save(thumb_path)
            thumbnail_path_rel = f'jackets/{thumb_name}'
        except Exception:
            pass

    db = get_db()
    cur = db.execute(
        "SELECT COALESCE(MAX(track_id), 0) + 1 AS next_id FROM track"
    )
    next_track_id = cur.fetchone()[0]
    db.execute(
        """INSERT INTO track (track_id, user_id, genre_id, title, description, price, file_path, preview_path, thumbnail_path, created_at)
           VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, DATETIME('now'))""",
        (next_track_id, user_id, title, description, price, file_path_rel, preview_path_rel, thumbnail_path_rel)
    )
    db.commit()

    product_url = url_for('product.product_detail', track_id=next_track_id)
    return jsonify({
        'status': 'published',
        'project_id': project_id,
        'track_id': next_track_id,
        'product_url': product_url,
    })
