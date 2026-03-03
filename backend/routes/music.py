from flask import Blueprint, render_template, flash, redirect, url_for, request
from utils.auth import get_current_user_id, is_logged_in
from utils.db import get_db

music_bp = Blueprint('music', __name__)


@music_bp.route('/music_make', methods=['GET', 'POST'])
def music_make():
    """楽曲制作ページ"""
    if not is_logged_in():
        flash('楽曲制作をご利用になるにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    if request.method == 'POST':
        # フォームデータから楽曲情報を取得
        user_id = get_current_user_id()
        title = request.form.get('title', '').strip()
        description = request.form.get('description', '').strip()
        # file_path = request.form.get('file_path')  # ファイルアップロード処理は別途実装
        
        if not title:
            flash('タイトルを入力してください。', 'error')
            return render_template('music_make.html')
        
        # 楽曲を登録（file_pathは今後実装）
        db = get_db()
        cursor = db.execute(
            """
            INSERT INTO track (user_id, title, description, file_path, created_at)
            VALUES (?, ?, ?, ?, DATETIME('now'))
            """,
            (user_id, title, description, None)  # file_pathは今後実装
        )
        db.commit()
        
        track_id = cursor.lastrowid
        
        flash('✨ 楽曲を作成しました！', 'success')
        return redirect(url_for('product.product_detail', track_id=track_id))
    
    return render_template('music_make.html')
