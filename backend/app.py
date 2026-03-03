from flask import Flask, session
from routes.auth import auth_bp
from routes.home import home_bp
from routes.search import search_bp
from routes.cart import cart_bp
from routes.history import history_bp
from routes.product import product_bp
from routes.user import user_bp
from routes.player import player_bp
from routes.music import music_bp
from routes.notification import notification_bp
from routes.api import api_bp
from utils.db import close_db
app = Flask(__name__,template_folder='../frontend/templates',static_folder='../frontend/static')
app.config['SECRET_KEY'] = 'your-secret-key-change-this-in-production'


@app.context_processor
def inject_search_keyword_history():
    return {
        'search_keyword_history': session.get('search_keyword_history', [])
    }
# リクエスト終了時にDB接続を自動的に閉じる
app.teardown_appcontext(close_db)
# Blueprintを登録
for blueprint in [auth_bp,home_bp,search_bp,cart_bp,history_bp,product_bp,user_bp,player_bp,music_bp,notification_bp,api_bp]:
    app.register_blueprint(blueprint)
if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True, use_reloader=False)