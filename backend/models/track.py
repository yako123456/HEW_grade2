from utils.db import query_db

def process_tracks_for_home(current_user_id):
    tracks = query_db("""
        SELECT t.*, u.username as creator_name
        FROM track t
        JOIN user u ON t.user_id = u.user_id
        ORDER BY t.created_at DESC 
        LIMIT 20
    """)
    if current_user_id:
        recommended_users = query_db("""
            SELECT user_id, username 
            FROM user 
            WHERE user_id != ? 
            AND user_id NOT IN (
                SELECT followee_id FROM follow WHERE follower_id = ?
            )
            LIMIT 5
        """, (current_user_id, current_user_id))
    else:
        recommended_users = []
    random_tracks = query_db("""
        SELECT t.*, u.username as creator_name
        FROM track t
        JOIN user u ON t.user_id = u.user_id
        ORDER BY RANDOM() 
        LIMIT 10
    """)
    # Swiper用にランダムな楽曲を取得
    random_tracks_swiper = query_db("""
        SELECT t.*, u.username as creator_name
        FROM track t
        JOIN user u ON t.user_id = u.user_id
        ORDER BY RANDOM()
        LIMIT 30
    """)
    return tracks, recommended_users, random_tracks, random_tracks_swiper


def get_all_tracks_with_details(current_user_id=None):
    """全楽曲を詳細情報付きで取得
    
    Args:
        current_user_id: 現在のユーザーID（オプション）
        
    Returns:
        list: 楽曲リスト
    """
    if current_user_id:
        # 1回のクエリでいいね状態も取得（N+1問題を回避）
        tracks = query_db(
            """
            SELECT t.*, u.username, 
                   CASE WHEN l.user_id IS NOT NULL THEN 1 ELSE 0 END as is_liked
            FROM track t
            JOIN user u ON t.user_id = u.user_id
            LEFT JOIN like l ON l.track_id = t.track_id AND l.user_id = ?
            ORDER BY t.created_at DESC
            """,
            (current_user_id,)
        )
    else:
        tracks = query_db(
            """
            SELECT t.*, u.username, 0 as is_liked
            FROM track t
            JOIN user u ON t.user_id = u.user_id
            ORDER BY t.created_at DESC
            """
        )
    
    # Rowオブジェクトを辞書に変換
    tracks = [dict(track) for track in tracks]
    
    # is_likedをbooleanに変換
    for track in tracks:
        track['is_liked'] = bool(track['is_liked'])
    
    return tracks
