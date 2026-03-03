from flask import Blueprint, render_template, session, flash, redirect, url_for, request
from utils.auth import get_current_user_id
from models.cart import (
    get_cart_items,
    add_to_cart as model_add_to_cart,
    remove_from_cart as model_remove_from_cart,
    process_checkout
)

cart_bp = Blueprint('cart', __name__)


@cart_bp.route('/cart')
def cart():
    """カート表示"""
    user_id = get_current_user_id()
    if not user_id:
        flash('カートを表示するにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    cart_items, total = get_cart_items(user_id)
    
    return render_template(
        'cart.html',
        cart_items=cart_items,
        total=total
    )


@cart_bp.route('/add_to_cart/<int:track_id>')
def add_to_cart(track_id):
    """カートに追加"""
    user_id = get_current_user_id()
    if not user_id:
        flash('カートに追加するにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    if model_add_to_cart(user_id, track_id):
        flash(f'トラックをカートに追加しました。', 'success')
    else:
        flash('すでにカートに入っています。', 'warning')
    
    # リダイレクト先を判定
    next_page = request.args.get('next')
    if next_page == 'detail':
        return redirect(url_for('product.product_detail', track_id=track_id))
    else:
        return redirect(url_for('home.home'))


@cart_bp.route('/remove_from_cart/<int:track_id>')
def remove_from_cart(track_id):
    """カートから削除"""
    user_id = get_current_user_id()
    if not user_id:
        return redirect(url_for('auth.login'))
    
    if model_remove_from_cart(user_id, track_id):
        flash(f'トラックをカートから削除しました。', 'info')
    else:
        flash('削除に失敗しました。', 'error')
    
    return redirect(url_for('cart.cart'))


@cart_bp.route('/checkout', methods=['GET', 'POST'])
def checkout():
    """決済処理"""
    user_id = get_current_user_id()
    if not user_id:
        flash('決済にはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    mode = session.get('checkout_mode', 'cart')
    track_id = session.get('target_track_id')
    
    # 決済処理実行
    success, total_price, error = process_checkout(user_id, mode, track_id)
    
    if not success:
        flash(f'決済処理中にエラーが発生しました: {error}', 'error')
        if mode == 'direct':
            return redirect(url_for('home.home'))
        else:
            return redirect(url_for('cart.cart'))
    
    # セッションクリア
    session.pop('checkout_mode', None)
    session.pop('target_track_id', None)
    
    return render_template(
        'checkout.html',
        total_price=total_price
    )
