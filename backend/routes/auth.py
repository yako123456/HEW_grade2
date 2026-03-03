import sqlite3
from flask import Blueprint, render_template, request, session, flash, redirect, url_for
from models.user import authenticate_user, is_email_exists, create_user

auth_bp = Blueprint('auth', __name__)


@auth_bp.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        email = request.form.get('email')
        password = request.form.get('password')
        success, user_data = authenticate_user(email, password)
        if success and user_data:
            session['user_id'] = user_data['user_id']
            session['username'] = user_data['username']
            flash(f'ようこそ、{user_data["username"]}さん。', 'success')
            return redirect(url_for('home.home'))
        else:
            flash('メールアドレスまたはパスワードが無効です。', 'error')    
    return render_template('login.html')

@auth_bp.route('/register', methods=['GET', 'POST'])
def register():
    if request.method == 'POST':
        username = request.form.get('username')
        email = request.form.get('email')
        password = request.form.get('password')
        password_confirm = request.form.get('password_confirm')
        if password != password_confirm:
            flash('パスワードが一致しません。', 'error')
            return render_template('register.html')
        if is_email_exists(email):
            flash('このメールアドレスは既に使用されています。', 'error')
            return render_template('register.html')
        try:
            new_user_id = create_user(username, email, password)
            session['user_id'] = new_user_id
            session['username'] = username
            flash(f'登録が完了しました！ようこそ、{username}さん。', 'success')
            return redirect(url_for('home.home'))
        except sqlite3.Error as e:
            flash(f'登録中にデータベースエラーが発生しました: {e}', 'error')
            return render_template('register.html')
    return render_template('register.html')


@auth_bp.route('/logout')
def logout():
    """ログアウト処理"""
    session.pop('user_id', None)
    session.pop('username', None)
    flash('ログアウトしました。', 'info')
    return redirect(url_for('home.home'))


