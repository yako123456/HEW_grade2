import sqlite3, os
from pathlib import Path
from werkzeug.security import generate_password_hash

# ---  パス設定 ---
# __file__ = "C:\My_code\HEW_2025_2\backend\DB_set\setup_db.py"
_root = Path(__file__).resolve().parent.parent.parent  # C:\My_code\HEW_2025_2
_default_db = str(_root / 'DataBase' / 'music_store.db')

# .env から LOCAL_PATH を読み込む（存在する場合）
_env = _root / '.env'
if _env.exists():
    with open(_env, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                os.environ[k.strip()] = v.strip().strip('"').strip("'")
DATABASE = os.getenv("LOCAL_PATH") or _default_db

def setup_database():
    # データベースファイルの親ディレクトリを作成
    db_path = Path(DATABASE)
    db_dir = db_path.parent
    
    if not db_dir.exists():
        db_dir.mkdir(parents=True, exist_ok=True)
        print(f"ディレクトリを作成しました: {db_dir}")
    
    print(f"データベースパス: {DATABASE}")
    
    if os.path.exists(DATABASE):
        try:
            os.remove(DATABASE)
            print(f"既存のデータベース '{DATABASE}' を削除しました。")
        except PermissionError:
            print("エラー: データベースファイルが他のプログラムで開かれているため削除できません。")
            return
    conn = sqlite3.connect(DATABASE)
    cur = conn.cursor()
    cur.executescript('''
            PRAGMA foreign_keys = ON;
            CREATE TABLE user (
                user_id INTEGER PRIMARY KEY,
                username TEXT NOT NULL, 
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE genre (
                genre_id INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE
            );
            CREATE TABLE track (
                track_id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL,
                genre_id INTEGER,
                title TEXT NOT NULL,
                description TEXT,
                price REAL NOT NULL DEFAULT 0.00,
                file_path TEXT NOT NULL DEFAULT '',        -- フルトラックのパス (tracks/track_XX.wav)
                preview_path TEXT NOT NULL DEFAULT '',     -- プレビュー用のパス (現在はfile_pathと同じ。将来的に秒数制限版を別途作成予定)
                thumbnail_path TEXT DEFAULT '',            -- ジャケット画像のパス (jackets/jacket_XX.svg)
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE ON UPDATE CASCADE,
                FOREIGN KEY (genre_id) REFERENCES genre (genre_id) ON DELETE SET NULL ON UPDATE CASCADE
            );
            CREATE TABLE cart (
                user_id INTEGER NOT NULL,
                track_id INTEGER NOT NULL,
                added_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (user_id, track_id),
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE,
                FOREIGN KEY (track_id) REFERENCES track (track_id) ON DELETE CASCADE
            );
            CREATE TABLE purchase (
                purchase_id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL,
                track_id INTEGER NOT NULL,
                price_at_buy REAL NOT NULL,
                currency TEXT NOT NULL DEFAULT 'JPY',
                payment_status TEXT NOT NULL DEFAULT 'PAID',
                payment_tx_id TEXT,
                purchased_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE,
                FOREIGN KEY (track_id) REFERENCES track (track_id) ON DELETE CASCADE
            );
            CREATE TABLE activity_log (
                log_id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL,
                track_id INTEGER,
                action_type TEXT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE,
                FOREIGN KEY (track_id) REFERENCES track (track_id) ON DELETE SET NULL
            );
            CREATE TABLE play_history (
                history_id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                track_id INTEGER NOT NULL,
                played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                source TEXT,
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE,
                FOREIGN KEY (track_id) REFERENCES track (track_id) ON DELETE CASCADE
            );
            CREATE TABLE follow (
                follower_id INTEGER NOT NULL,
                followee_id INTEGER NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (follower_id, followee_id),
                FOREIGN KEY (follower_id) REFERENCES user (user_id) ON DELETE CASCADE,
                FOREIGN KEY (followee_id) REFERENCES user (user_id) ON DELETE CASCADE
            );
            CREATE TABLE like (
                like_id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL,
                track_id INTEGER NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE,
                FOREIGN KEY (track_id) REFERENCES track (track_id) ON DELETE CASCADE
            );
            CREATE TABLE comment (
                comment_id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL,
                track_id INTEGER NOT NULL,
                parent_comment_id INTEGER,
                content TEXT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE,
                FOREIGN KEY (track_id) REFERENCES track (track_id) ON DELETE CASCADE,
                FOREIGN KEY (parent_comment_id) REFERENCES comment (comment_id) ON DELETE SET NULL
            );
            CREATE TABLE tags (
                tag_id INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE
            );

            CREATE TABLE audio_files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                filename TEXT NOT NULL,
                original_filename TEXT NOT NULL,
                file_path TEXT NOT NULL,
                file_type TEXT NOT NULL,
                file_size INTEGER,
                duration REAL,
                category TEXT DEFAULT 'other',
                title TEXT,
                description TEXT,
                price REAL DEFAULT 0.0,
                is_for_sale INTEGER DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE
            );
            CREATE TABLE projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL DEFAULT 'Untitled Project',
                description TEXT,
                bpm INTEGER DEFAULT 120,
                duration REAL DEFAULT 60.0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE
            );
            CREATE TABLE tracks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                name TEXT DEFAULT 'Track',
                order_index INTEGER DEFAULT 0,
                volume REAL DEFAULT 1.0,
                pan REAL DEFAULT 0.0,
                is_muted INTEGER DEFAULT 0,
                is_solo INTEGER DEFAULT 0,
                FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
            );
            CREATE TABLE project_tracks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                track_id INTEGER NOT NULL,
                audio_file_id INTEGER NOT NULL,
                start_time REAL DEFAULT 0.0,
                end_time REAL,
                offset REAL DEFAULT 0.0,
                volume REAL DEFAULT 1.0,
                fade_in REAL DEFAULT 0.0,
                fade_out REAL DEFAULT 0.0,
                trim_start REAL DEFAULT 0.0,
                trim_end REAL,
                FOREIGN KEY (track_id) REFERENCES tracks (id) ON DELETE CASCADE,
                FOREIGN KEY (audio_file_id) REFERENCES audio_files (id) ON DELETE CASCADE
            );
    ''')
    
    # ---  初期データ挿入 ---
    hashed_password = generate_password_hash("password")
    
    cur.executemany("""
        INSERT INTO user (user_id, username, email, password_hash, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
    """, [
        (1, 'admin', 'admin@example.com', hashed_password, '2025-12-02 06:02:49', '2025-12-02 06:02:49'),
        (2, 'creator_aya', 'aya@example.com', hashed_password, '2025-12-02 06:02:49', '2025-12-02 06:02:49'),
        (3, 'creator_ken', 'ken@example.com', hashed_password, '2025-12-02 06:02:49', '2025-12-02 06:02:49'),
        (4, 'listener_taro', 'taro@example.com', hashed_password, '2025-12-02 06:02:49', '2025-12-02 06:02:49'),
        (5, 'listener_hana', 'hana@example.com', hashed_password, '2025-12-02 06:02:49', '2025-12-02 06:02:49'),
        (6, 'listener_guest', 'guest@example.com', hashed_password, '2025-12-02 06:02:49', '2025-12-02 06:02:49'),
    ])

    cur.executemany("INSERT INTO genre (genre_id, name) VALUES (?, ?)", 
                       [(1, 'Rock'), (2, 'Pop'), (3, 'Jazz'), (4, 'LoFi'), (5, 'BGM'), (6, 'EDM')])

    # DAW用オーディオライブラリ（DataBase/tracks の WAV をサンプルとして登録）
    _audio_categories = ['drums', 'bass', 'melody', 'fx']
    _audio_rows = []
    for i in range(1, 25):
        fn = f'track_{i:02d}.wav'
        cat = _audio_categories[(i - 1) // 6]
        _audio_rows.append((1, fn, fn, f'tracks/{fn}', 'wav', None, None, cat, f'Sample {i}', None, 0.0, 0))
    cur.executemany("""
        INSERT INTO audio_files (user_id, filename, original_filename, file_path, file_type, file_size, duration, category, title, description, price, is_for_sale)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, _audio_rows)

    cur.executemany("""
        INSERT INTO track (track_id, user_id, genre_id, title, description, price, file_path, preview_path, thumbnail_path, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, [
        (1, 2, 1, '夜明けのロック', '疾走感のあるロックチューン', 300.0, 'tracks/track_01.wav', 'tracks/track_01.wav', 'jackets/jacket_1.svg', '2025-11-22 06:02:49'),
        (2, 2, 5, '放課後チル', '勉強・作業用のチルBGM', 200.0, 'tracks/track_02.wav', 'tracks/track_02.wav', 'jackets/jacket_2.svg', '2025-11-23 06:02:49'),
        (3, 2, 2, '輝くポップ', '明るく前向きなポップス', 250.0, 'tracks/track_03.wav', 'tracks/track_03.wav', 'jackets/jacket_3.svg', '2025-11-24 06:02:49'),
        (4, 3, 3, '深夜のジャズバー', 'しっとり系ジャズBGM', 400.0, 'tracks/track_04.wav', 'tracks/track_04.wav', 'jackets/jacket_4.svg', '2025-11-25 06:02:49'),
        (5, 3, 6, '月夜のEDM', 'クラブ風のEDMトラック', 350.0, 'tracks/track_05.wav', 'tracks/track_05.wav', 'jackets/jacket_5.svg', '2025-11-26 06:02:49'),
        (6, 3, 4, '静かな朝', 'LoFi系のまったりBGM', 200.0, 'tracks/track_06.wav', 'tracks/track_06.wav', 'jackets/jacket_6.svg', '2025-11-27 06:02:49'),
        (7, 2, 1, 'サンライズロック', 'エネルギッシュなロック', 320.0, 'tracks/track_07.wav', 'tracks/track_07.wav', 'jackets/jacket_7.svg', '2025-11-28 06:02:49'),
        (8, 2, 2, 'ハッピーポップ', '楽しい気分になれるポップス', 230.0, 'tracks/track_08.wav', 'tracks/track_08.wav', 'jackets/jacket_8.svg', '2025-11-29 06:02:49'),
        (9, 3, 3, 'スムースジャズ', '大人な雰囲気のジャズ', 380.0, 'tracks/track_09.wav', 'tracks/track_09.wav', 'jackets/jacket_9.svg', '2025-11-30 06:02:49'),
        (10, 2, 4, 'カフェLoFi', 'カフェで流れるLoFi', 210.0, 'tracks/track_10.wav', 'tracks/track_10.wav', 'jackets/jacket_10.svg', '2025-12-01 06:02:49'),
        (11, 3, 5, '勉強用BGM', '集中力アップのBGM', 190.0, 'tracks/track_11.wav', 'tracks/track_11.wav', 'jackets/jacket_11.svg', '2025-12-02 06:02:49'),
        (12, 2, 6, 'ダンスフロア', '踊りたくなるEDM', 360.0, 'tracks/track_12.wav', 'tracks/track_12.wav', 'jackets/jacket_12.svg', '2025-12-03 06:02:49'),
        (13, 3, 1, 'エレキギター', 'ギターソロが光るロック', 340.0, 'tracks/track_13.wav', 'tracks/track_13.wav', 'jackets/jacket_13.svg', '2025-12-04 06:02:49'),
        (14, 2, 2, 'サマーポップ', '夏を感じるポップス', 260.0, 'tracks/track_14.wav', 'tracks/track_14.wav', 'jackets/jacket_14.svg', '2025-12-05 06:02:49'),
        (15, 3, 3, 'ピアノジャズ', 'ピアノメインのジャズ', 390.0, 'tracks/track_15.wav', 'tracks/track_15.wav', 'jackets/jacket_15.svg', '2025-12-06 06:02:49'),
        (16, 2, 4, '雨音LoFi', '雨の日に聴きたいLoFi', 220.0, 'tracks/track_16.wav', 'tracks/track_16.wav', 'jackets/jacket_16.svg', '2025-12-07 06:02:49'),
        (17, 3, 5, '睡眠用BGM', 'リラックスできるBGM', 180.0, 'tracks/track_17.wav', 'tracks/track_17.wav', 'jackets/jacket_17.svg', '2025-12-08 06:02:49'),
        (18, 2, 6, 'テクノビート', '電子音が響くEDM', 370.0, 'tracks/track_18.wav', 'tracks/track_18.wav', 'jackets/jacket_18.svg', '2025-12-09 06:02:49'),
        (19, 3, 1, 'ドラムロック', 'ドラムが印象的なロック', 310.0, 'tracks/track_19.wav', 'tracks/track_19.wav', 'jackets/jacket_19.svg', '2025-12-10 06:02:49'),
        (20, 2, 2, 'ウィンターポップ', '冬を感じるポップス', 240.0, 'tracks/track_20.wav', 'tracks/track_20.wav', 'jackets/jacket_20.svg', '2025-12-11 06:02:49'),
        (21, 3, 3, 'バラードジャズ', 'しっとりしたジャズバラード', 410.0, 'tracks/track_21.wav', 'tracks/track_21.wav', 'jackets/jacket_21.svg', '2025-12-12 06:02:49'),
        (22, 2, 4, '夜更けLoFi', '深夜に聴きたいLoFi', 200.0, 'tracks/track_22.wav', 'tracks/track_22.wav', 'jackets/jacket_22.svg', '2025-12-13 06:02:49'),
        (23, 3, 5, '作業用BGM', '作業がはかどるBGM', 195.0, 'tracks/track_23.wav', 'tracks/track_23.wav', 'jackets/jacket_23.svg', '2025-12-14 06:02:49'),
        (24, 2, 6, 'フェスティバルEDM', 'フェス向けの盛り上がるEDM', 380.0, 'tracks/track_24.wav', 'tracks/track_24.wav', 'jackets/jacket_24.svg', '2025-12-15 06:02:49'),
    ])
    cur.executemany("""
        INSERT INTO purchase (purchase_id, user_id, track_id, price_at_buy, payment_status, purchased_at)
        VALUES (?, ?, ?, ?, ?, ?)
    """, [
        (1, 4, 1, 300.0, 'PAID', '2025-11-27 06:02:49'),
        (2, 5, 6, 200.0, 'PAID', '2025-11-30 06:02:49'),
    ])

    # フォロー関係の初期データ
    cur.executemany("""
        INSERT INTO follow (follower_id, followee_id, created_at)
        VALUES (?, ?, ?)
    """, [
        # listener_taro(4) が creator_aya(2) と creator_ken(3) をフォロー
        (4, 2, '2025-11-25 10:00:00'),
        (4, 3, '2025-11-26 10:00:00'),
        # listener_hana(5) が creator_ken(3) をフォロー
        (5, 3, '2025-11-28 10:00:00'),
        # listener_guest(6) が creator_aya(2) をフォロー
        (6, 2, '2025-11-29 10:00:00'),
        # creator_aya(2) が creator_ken(3) をフォロー（相互フォロー）
        (2, 3, '2025-12-01 10:00:00'),
        # creator_ken(3) が creator_aya(2) をフォロー（相互フォロー）
        (3, 2, '2025-12-01 12:00:00'),
    ])

    # いいねの初期データ
    cur.executemany("""
        INSERT INTO "like" (like_id, user_id, track_id, created_at)
        VALUES (?, ?, ?, ?)
    """, [
        (1, 4, 1, '2025-11-27 08:00:00'),  # taro が 夜明けのロック をいいね
        (2, 4, 3, '2025-11-28 09:00:00'),  # taro が 輝くポップ をいいね
        (3, 4, 5, '2025-11-29 10:00:00'),  # taro が 月夜のEDM をいいね
        (4, 5, 2, '2025-11-28 11:00:00'),  # hana が 放課後チル をいいね
        (5, 5, 4, '2025-11-29 12:00:00'),  # hana が 深夜のジャズバー をいいね
        (6, 5, 6, '2025-11-30 08:00:00'),  # hana が 静かな朝 をいいね
        (7, 6, 1, '2025-12-01 10:00:00'),  # guest が 夜明けのロック をいいね
        (8, 6, 7, '2025-12-02 10:00:00'),  # guest が サンライズロック をいいね
        (9, 2, 4, '2025-12-01 14:00:00'),  # aya が 深夜のジャズバー をいいね
        (10, 3, 1, '2025-12-01 15:00:00'), # ken が 夜明けのロック をいいね
    ])

    # 再生履歴の初期データ
    cur.executemany("""
        INSERT INTO play_history (user_id, track_id, played_at)
        VALUES (?, ?, ?)
    """, [
        (4, 1, '2025-12-01 10:00:00'),
        (4, 3, '2025-12-01 11:00:00'),
        (4, 5, '2025-12-01 12:00:00'),
        (4, 7, '2025-12-02 09:00:00'),
        (5, 2, '2025-12-01 14:00:00'),
        (5, 4, '2025-12-01 15:00:00'),
        (5, 6, '2025-12-02 10:00:00'),
        (6, 1, '2025-12-02 11:00:00'),
        (6, 8, '2025-12-02 12:00:00'),
    ])

    # インデックス作成
    cur.execute("CREATE INDEX IF NOT EXISTS idx_play_history_user_time ON play_history(user_id, played_at);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_play_history_track ON play_history(track_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_audio_files_user_id ON audio_files(user_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_tracks_project_id ON tracks(project_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_project_tracks_track_id ON project_tracks(track_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_project_tracks_audio_file_id ON project_tracks(audio_file_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_follow_follower ON follow(follower_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_follow_followee ON follow(followee_id);")
    cur.execute('CREATE INDEX IF NOT EXISTS idx_like_user ON "like"(user_id);')
    cur.execute('CREATE INDEX IF NOT EXISTS idx_like_track ON "like"(track_id);')
    cur.execute("CREATE INDEX IF NOT EXISTS idx_track_user ON track(user_id);")

    conn.commit()
    conn.close()
    print(f"データベースを作成しました: {DATABASE}")


if __name__ == '__main__':
    try:
        setup_database()
    except Exception as e:
        print(f"致命的なエラーが発生しました: {e}")