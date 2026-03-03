from utils.db import query_db


def get_short_tracks(current_user_id=None):
    """ショート動画用の楽曲一覧を取得
    
    Args:
        current_user_id: ログイン中のユーザーID（任意）
        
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
            LIMIT 50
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
            LIMIT 50
            """
        )
    
    # Rowオブジェクトを辞書に変換
    tracks = [dict(track) for track in tracks]
    
    # is_likedをbooleanに変換
    for track in tracks:
        track['is_liked'] = bool(track['is_liked'])
    
    return tracks
