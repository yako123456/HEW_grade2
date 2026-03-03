from flask import Blueprint, render_template, session, flash, redirect, url_for, jsonify
import os
from pathlib import Path
from utils.auth import get_current_user_id
from models.product import get_product_detail, toggle_like as model_toggle_like
from models.cart import is_track_purchased
from utils.db import query_db, get_db

product_bp = Blueprint('product', __name__)

# DataBase 絶対パス（削除時にファイル削除するため）
_db_root = Path(__file__).resolve().parent.parent.parent
_db_path = _db_root / 'DataBase'


@product_bp.route('/product_detail/<int:track_id>')
def product_detail(track_id):
    """商品詳細表示"""
    user_id = get_current_user_id()
    detail = get_product_detail(track_id, user_id)
    
    if not detail:
        flash('指定された楽曲が見つかりませんでした。', 'error')
        return redirect(url_for('home.home'))
    
    return render_template(
        'product_detail.html',
        track=detail['track'],
        is_owner_or_purchased=detail['is_owner_or_purchased'],
        is_in_cart=detail['is_in_cart'],
        is_liked=detail['is_liked'],
        is_following=detail['is_following'],
        comments=detail['comments']
    )


@product_bp.route('/buy_now/<int:track_id>')
def buy_now(track_id):
    """今すぐ買う"""
    user_id = get_current_user_id()
    if not user_id:
        flash('購入にはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    track = query_db(
        """
        SELECT price, user_id, title
        FROM track
        WHERE track_id = ?
        """,
        (track_id,),
        one=True
    )
    
    if not track:
        flash('指定された楽曲が見つかりませんでした。', 'error')
        return redirect(url_for('home.home'))
    
    if track['user_id'] == user_id or is_track_purchased(user_id, track_id):
        flash('この楽曲はすでに購入済みか、あなたの投稿です。', 'warning')
        return redirect(url_for('product.product_detail', track_id=track_id))
    
    # 直接購入モードを設定
    session['checkout_mode'] = 'direct'
    session['target_track_id'] = track_id
    
    # 決済ルートへリダイレクト
    return redirect(url_for('cart.checkout'))


@product_bp.route('/like/<int:track_id>', methods=['POST'])
def toggle_like(track_id):
    """いいねのトグル（AJAX）"""
    user_id = get_current_user_id()
    if not user_id:
        return jsonify({
            'success': False,
            'message': 'ログインが必要です'
        }), 401
    
    action, new_count = model_toggle_like(user_id, track_id)
    
    message = 'いいねしました' if action == 'liked' else 'いいねを解除しました'
    
    return jsonify({
        'success': True,
        'action': action,
        'message': message,
        'new_count': new_count
    })


def _safe_remove_file(rel_path):
    """DataBase 配下のファイルを安全に削除（rel_path に .. が含まれていなければ削除）"""
    if not rel_path or '..' in rel_path:
        return
    full = _db_path / rel_path
    try:
        if full.is_file():
            os.remove(str(full))
    except Exception:
        pass


@product_bp.route('/track/<int:track_id>/delete', methods=['POST'])
def delete_track(track_id):
    """投稿した曲を削除（投稿者のみ）。DB のレコードに加え、音源・プレビュー・ジャケットファイルも削除する。"""
    user_id = get_current_user_id()
    if not user_id:
        return jsonify({'success': False, 'message': 'ログインが必要です'}), 401

    row = query_db(
        "SELECT track_id, user_id, file_path, preview_path, thumbnail_path FROM track WHERE track_id = ?",
        (track_id,),
        one=True
    )
    if not row:
        return jsonify({'success': False, 'message': '楽曲が見つかりません'}), 404
    row = dict(row)
    if row['user_id'] != user_id:
        return jsonify({'success': False, 'message': '自分の投稿のみ削除できます'}), 403

    # 先にファイルを削除（DB 削除前にパスを取得するため）
    for key in ('file_path', 'preview_path', 'thumbnail_path'):
        path = row.get(key)
        if path:
            _safe_remove_file(path.strip())

    db = get_db()
    try:
        db.execute("DELETE FROM track WHERE track_id = ? AND user_id = ?", (track_id, user_id))
        db.commit()
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

    return jsonify({'success': True, 'message': '削除しました'}), 200
