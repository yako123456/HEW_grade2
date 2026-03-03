from utils.db import query_db, get_db
from werkzeug.security import check_password_hash, generate_password_hash


def ensure_user_profile_columns():
    db = get_db()
    cur = db.execute("PRAGMA table_info(user)")
    columns = {row[1] for row in cur.fetchall()}
    cur.close()

    if 'icon_path' not in columns:
        db.execute("ALTER TABLE user ADD COLUMN icon_path TEXT DEFAULT ''")
    if 'background_path' not in columns:
        db.execute("ALTER TABLE user ADD COLUMN background_path TEXT DEFAULT ''")

    db.execute(
        """
        UPDATE user
        SET
            icon_path = REPLACE(COALESCE(icon_path, ''), ?, '/'),
            background_path = REPLACE(COALESCE(background_path, ''), ?, '/')
        WHERE icon_path LIKE ? OR background_path LIKE ?
        """,
        ('\\', '\\', '%\\%', '%\\%')
    )

    db.commit()


def update_user_profile(user_id, username=None, icon_path=None, background_path=None):
    ensure_user_profile_columns()

    fields = []
    values = []

    if username is not None:
        fields.append("username = ?")
        values.append(username)
    if icon_path is not None:
        fields.append("icon_path = ?")
        values.append(icon_path.replace('\\', '/'))
    if background_path is not None:
        fields.append("background_path = ?")
        values.append(background_path.replace('\\', '/'))

    fields.append("updated_at = DATETIME('now')")

    db = get_db()
    values.append(user_id)
    db.execute(
        f"""
        UPDATE user
        SET {', '.join(fields)}
        WHERE user_id = ?
        """,
        tuple(values)
    )
    db.commit()

def authenticate_user(email, password):
    if not email or not password:
        return False, None
    user = query_db(
        """
        SELECT user_id, username, password_hash 
        FROM user 
        WHERE email = ?
        """,
        (email,),
        one=True
    )
    if user and check_password_hash(user['password_hash'], password):
        return True, dict(user)
    return False, None

def is_email_exists(email):
    if not email:
        return False
    existing_user = query_db(
        """
        SELECT user_id 
        FROM user 
        WHERE email = ?
        """,
        (email,),
        one=True
    )
    return bool(existing_user)

def create_user(username, email, password):
    hashed_password = generate_password_hash(password)
    db = get_db()
    cursor = db.cursor()
    cursor.execute(
        """
        INSERT INTO user (username, email, password_hash, created_at, updated_at)
        VALUES (?, ?, ?, DATETIME('now'), DATETIME('now'))
        """,
        (username, email, hashed_password)
    )
    db.commit()
    return cursor.lastrowid


def get_liked_tracks(user_id):
    """いいねした楽曲一覧を取得
    
    Args:
        user_id: ユーザーID
        
    Returns:
        list: いいねした楽曲リスト
    """
    tracks = query_db(
        """
        SELECT t.*, u.username, l.created_at AS liked_at
        FROM like l
        JOIN track t ON l.track_id = t.track_id
        JOIN user u ON t.user_id = u.user_id
        WHERE l.user_id = ?
        ORDER BY l.created_at DESC
        """,
        (user_id,)
    )
    
    return tracks


def toggle_follow(follower_id, followee_id):
    """フォロー/アンフォローのトグル
    
    Args:
        follower_id: フォローする側のユーザーID
        followee_id: フォローされる側のユーザーID
        
    Returns:
        str: 'followed' or 'unfollowed'
    """
    if follower_id == followee_id:
        return None
    
    db = get_db()
    
    existing = query_db(
        """
        SELECT * FROM follow
        WHERE follower_id = ? AND followee_id = ?
        """,
        (follower_id, followee_id),
        one=True
    )
    
    if existing:
        db.execute(
            """
            DELETE FROM follow
            WHERE follower_id = ? AND followee_id = ?
            """,
            (follower_id, followee_id)
        )
        status = 'unfollowed'
    else:
        db.execute(
            """
            INSERT INTO follow (follower_id, followee_id, created_at)
            VALUES (?, ?, DATETIME('now'))
            """,
            (follower_id, followee_id)
        )
        status = 'followed'
    
    db.commit()
    
    return status


def get_mypage_data(user_id):
    """マイページ用のデータを取得
    
    Args:
        user_id: ユーザーID
        
    Returns:
        dict: マイページデータ
    """
    ensure_user_profile_columns()

    # プロフィール情報
    profile = query_db(
        """
        SELECT user_id, username, email, created_at, icon_path, background_path
        FROM user
        WHERE user_id = ?
        """,
        (user_id,),
        one=True
    )
    if profile:
        profile = dict(profile)
        profile['icon_path'] = (profile.get('icon_path') or '').replace('\\', '/')
        profile['background_path'] = (profile.get('background_path') or '').replace('\\', '/')
    
    # 自分の楽曲
    my_tracks = query_db(
        """
        SELECT t.*, u.username as creator_name
        FROM track t
        JOIN user u ON t.user_id = u.user_id
        WHERE t.user_id = ?
        ORDER BY t.created_at DESC
        """,
        (user_id,)
    )
    
    # いいねした楽曲（テンプレート用に creator_name を付与）
    liked_tracks = get_liked_tracks(user_id)
    liked_tracks = [dict(t) for t in liked_tracks]
    for t in liked_tracks:
        t['creator_name'] = t.get('username', '')
    
    # 購入した楽曲（投稿・いいねと同じカード表示用）
    purchased_tracks = query_db(
        """
        SELECT p.purchased_at, p.price_at_buy, t.*, u.username as creator_name
        FROM purchase p
        JOIN track t ON p.track_id = t.track_id
        JOIN user u ON t.user_id = u.user_id
        WHERE p.user_id = ?
        ORDER BY p.purchased_at DESC
        """,
        (user_id,)
    )
    
    # フォロー中ユーザー
    following_list = query_db(
        """
        SELECT u.user_id, u.username
        FROM follow f
        JOIN user u ON f.followee_id = u.user_id
        WHERE f.follower_id = ?
        ORDER BY f.created_at DESC
        """,
        (user_id,)
    )
    
    # フォロワー
    followers_list = query_db(
        """
        SELECT u.user_id, u.username
        FROM follow f
        JOIN user u ON f.follower_id = u.user_id
        WHERE f.followee_id = ?
        ORDER BY f.created_at DESC
        """,
        (user_id,)
    )
    
    return {
        'db_profile': profile,
        'my_tracks': my_tracks,
        'liked_tracks': liked_tracks,
        'purchased_tracks': purchased_tracks,
        'following_list': following_list,
        'followers_list': followers_list
    }