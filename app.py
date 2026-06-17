import os
import sqlite3
import datetime
import requests
import xml.etree.ElementTree as ET
from flask import Flask, render_template, jsonify, request
from bs4 import BeautifulSoup

app = Flask(__name__)
DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tweets.db')
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

# Initialize SQLite database for logged tweets
def init_db():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS shared_tweets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            release_date TEXT,
            release_type TEXT,
            release_text TEXT,
            tweet_text TEXT,
            shared_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    conn.commit()
    conn.close()

init_db()

# Cache variables to avoid hammering the Google feed
cache_data = None
cache_time = None
CACHE_EXPIRY_SECONDS = 300  # 5 minutes cache

def fetch_and_parse_feed(force_refresh=False):
    global cache_data, cache_time
    now = datetime.datetime.now()
    
    if not force_refresh and cache_data and cache_time and (now - cache_time).total_seconds() < CACHE_EXPIRY_SECONDS:
        return cache_data
        
    try:
        response = requests.get(FEED_URL, timeout=10)
        response.raise_for_status()
        
        root = ET.fromstring(response.content)
        ns = {'atom': 'http://www.w3.org/2005/Atom'}
        entries = root.findall('atom:entry', ns)
        
        parsed_entries = []
        # Index to give each release note a unique ID for referencing in front-end
        note_id = 0
        
        for entry in entries:
            date_title = entry.find('atom:title', ns).text
            updated = entry.find('atom:updated', ns).text
            published = entry.find('atom:published', ns)
            published_text = published.text if published is not None else updated
            content_elem = entry.find('atom:content', ns)
            
            if content_elem is None or not content_elem.text:
                continue
                
            soup = BeautifulSoup(content_elem.text, 'html.parser')
            h3s = soup.find_all('h3')
            
            if not h3s:
                note_id += 1
                parsed_entries.append({
                    'id': f"note_{note_id}",
                    'date': date_title,
                    'updated': updated,
                    'type': 'General',
                    'description_html': str(soup),
                    'description_text': soup.get_text().strip()
                })
                continue
                
            for i, h3 in enumerate(h3s):
                note_type = h3.get_text().strip()
                # Get siblings until the next h3
                siblings = []
                curr = h3.next_sibling
                while curr and curr.name != 'h3':
                    siblings.append(curr)
                    curr = curr.next_sibling
                
                desc_soup = BeautifulSoup("", 'html.parser')
                for s in siblings:
                    desc_soup.append(s)
                
                description_html = str(desc_soup).strip()
                description_text = desc_soup.get_text().strip()
                
                note_id += 1
                parsed_entries.append({
                    'id': f"note_{note_id}",
                    'date': date_title,
                    'updated': updated,
                    'type': note_type,
                    'description_html': description_html,
                    'description_text': description_text
                })
        
        cache_data = parsed_entries
        cache_time = now
        return parsed_entries
    except Exception as e:
        # Fallback to cache if request fails, otherwise re-raise
        if cache_data:
            return cache_data
        raise e

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/releases', methods=['GET'])
def get_releases():
    force_refresh = request.args.get('refresh', 'false').lower() == 'true'
    try:
        data = fetch_and_parse_feed(force_refresh=force_refresh)
        return jsonify({
            'success': True,
            'releases': data,
            'cached_at': cache_time.strftime('%Y-%m-%d %H:%M:%S') if cache_time else None
        })
    except Exception as e:
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

@app.route('/api/tweets', methods=['GET', 'POST'])
def handle_tweets():
    if request.method == 'POST':
        data = request.json
        release_date = data.get('release_date')
        release_type = data.get('release_type')
        release_text = data.get('release_text')
        tweet_text = data.get('tweet_text')
        
        if not tweet_text:
            return jsonify({'success': False, 'error': 'Tweet text is required'}), 400
            
        try:
            conn = sqlite3.connect(DB_PATH)
            cursor = conn.cursor()
            cursor.execute('''
                INSERT INTO shared_tweets (release_date, release_type, release_text, tweet_text)
                VALUES (?, ?, ?, ?)
            ''', (release_date, release_type, release_text, tweet_text))
            conn.commit()
            conn.close()
            return jsonify({'success': True, 'message': 'Tweet logged successfully!'})
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500
    else:
        # GET - return history of tweets
        try:
            conn = sqlite3.connect(DB_PATH)
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            cursor.execute('SELECT * FROM shared_tweets ORDER BY shared_at DESC')
            rows = cursor.fetchall()
            tweets = [dict(row) for row in rows]
            conn.close()
            return jsonify({'success': True, 'tweets': tweets})
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500

if __name__ == '__main__':
    app.run(debug=True, port=5000)
