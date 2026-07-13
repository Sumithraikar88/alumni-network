from flask import Flask, request, jsonify, send_from_directory
import sqlite3
import hashlib
import os

app = Flask(__name__, static_folder='static')
DATABASE = 'database.db'

def get_db():
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    c = conn.cursor()

    c.execute('''CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'alumni',
        department TEXT,
        batch TEXT,
        phone TEXT,
        company TEXT,
        designation TEXT,
        location TEXT,
        bio TEXT,
        status TEXT DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )''')

    c.execute('''CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT,
        event_date TEXT NOT NULL,
        venue TEXT,
        created_by INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id)
    )''')

    c.execute('''CREATE TABLE IF NOT EXISTS event_rsvp (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER,
        user_id INTEGER,
        status TEXT DEFAULT 'going',
        FOREIGN KEY (event_id) REFERENCES events(id),
        FOREIGN KEY (user_id) REFERENCES users(id)
    )''')

    c.execute('''CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        company TEXT NOT NULL,
        description TEXT,
        location TEXT,
        job_type TEXT,
        posted_by INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (posted_by) REFERENCES users(id)
    )''')

    admin_pass = hashlib.sha256('admin123'.encode()).hexdigest()
    c.execute("INSERT OR IGNORE INTO users (id, name, email, password, role, status) VALUES (1, 'Admin', 'admin@college.edu', ?, 'admin', 'approved')", (admin_pass,))

    conn.commit()
    conn.close()

@app.route('/')
def index():
    return send_from_directory('static', 'index.html')

@app.route('/api/register', methods=['POST'])
def register():
    data = request.get_json()
    conn = get_db()
    c = conn.cursor()
    hashed = hashlib.sha256(data['password'].encode()).hexdigest()
    try:
        c.execute('''INSERT INTO users (name, email, password, department, batch, phone, company, designation, location, bio)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''',
                  (data['name'], data['email'], hashed, data.get('department',''), data.get('batch',''),
                   data.get('phone',''), data.get('company',''), data.get('designation',''), data.get('location',''), data.get('bio','')))
        conn.commit()
        return jsonify({'success': True, 'message': 'Registration successful. Awaiting admin approval.'})
    except sqlite3.IntegrityError:
        return jsonify({'success': False, 'message': 'Email already exists'}), 400
    finally:
        conn.close()

@app.route('/api/login', methods=['POST'])
def login():
    data = request.get_json()
    conn = get_db()
    c = conn.cursor()
    hashed = hashlib.sha256(data['password'].encode()).hexdigest()
    c.execute("SELECT * FROM users WHERE email = ? AND password = ?", (data['email'], hashed))
    user = c.fetchone()
    conn.close()
    if user:
        if user['status'] != 'approved' and user['role'] != 'admin':
            return jsonify({'success': False, 'message': 'Account pending approval'}), 403
        return jsonify({
            'success': True,
            'user': {
                'id': user['id'], 'name': user['name'], 'email': user['email'],
                'role': user['role'], 'department': user['department'], 'batch': user['batch']
            }
        })
    return jsonify({'success': False, 'message': 'Invalid credentials'}), 401

@app.route('/api/alumni', methods=['GET'])
def get_alumni():
    dept = request.args.get('department', '')
    batch = request.args.get('batch', '')
    search = request.args.get('search', '')
    conn = get_db()
    c = conn.cursor()
    query = "SELECT id, name, email, department, batch, company, designation, location, bio FROM users WHERE role = 'alumni' AND status = 'approved'"
    params = []
    if dept:
        query += " AND department = ?"; params.append(dept)
    if batch:
        query += " AND batch = ?"; params.append(batch)
    if search:
        query += " AND (name LIKE ? OR company LIKE ? OR designation LIKE ?)"
        params.extend([f'%{search}%', f'%{search}%', f'%{search}%'])
    c.execute(query, params)
    alumni = [dict(row) for row in c.fetchall()]
    conn.close()
    return jsonify(alumni)

@app.route('/api/profile/<int:user_id>', methods=['GET'])
def get_profile(user_id):
    conn = get_db()
    c = conn.cursor()
    c.execute("SELECT id, name, email, department, batch, phone, company, designation, location, bio, role, status FROM users WHERE id = ?", (user_id,))
    user = c.fetchone()
    conn.close()
    if user:
        return jsonify(dict(user))
    return jsonify({'error': 'Not found'}), 404

@app.route('/api/profile/<int:user_id>', methods=['PUT'])
def update_profile(user_id):
    data = request.get_json()
    conn = get_db()
    c = conn.cursor()
    c.execute('''UPDATE users SET phone=?, company=?, designation=?, location=?, bio=? WHERE id=?''',
              (data.get('phone',''), data.get('company',''), data.get('designation',''), data.get('location',''), data.get('bio',''), user_id))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/events', methods=['GET', 'POST'])
def events():
    conn = get_db()
    c = conn.cursor()
    if request.method == 'POST':
        data = request.get_json()
        c.execute("INSERT INTO events (title, description, event_date, venue, created_by) VALUES (?, ?, ?, ?, ?)",
                  (data['title'], data.get('description',''), data['date'], data.get('venue',''), data['created_by']))
        conn.commit()
        conn.close()
        return jsonify({'success': True, 'id': c.lastrowid})
    c.execute("SELECT e.*, u.name as creator FROM events e JOIN users u ON e.created_by = u.id ORDER BY event_date")
    events = [dict(row) for row in c.fetchall()]
    conn.close()
    return jsonify(events)

@app.route('/api/events/<int:event_id>/rsvp', methods=['POST'])
def rsvp(event_id):
    data = request.get_json()
    conn = get_db()
    c = conn.cursor()
    c.execute("SELECT * FROM event_rsvp WHERE event_id = ? AND user_id = ?", (event_id, data['user_id']))
    if c.fetchone():
        conn.close()
        return jsonify({'success': False, 'message': 'Already RSVPed'}), 400
    c.execute("INSERT INTO event_rsvp (event_id, user_id) VALUES (?, ?)", (event_id, data['user_id']))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/events/<int:event_id>/rsvps', methods=['GET'])
def get_rsvps(event_id):
    conn = get_db()
    c = conn.cursor()
    c.execute("SELECT COUNT(*) as count FROM event_rsvp WHERE event_id = ?", (event_id,))
    count = c.fetchone()['count']
    conn.close()
    return jsonify({'count': count})

@app.route('/api/jobs', methods=['GET', 'POST'])
def jobs():
    conn = get_db()
    c = conn.cursor()
    if request.method == 'POST':
        data = request.get_json()
        c.execute("INSERT INTO jobs (title, company, description, location, job_type, posted_by) VALUES (?, ?, ?, ?, ?, ?)",
                  (data['title'], data['company'], data.get('description',''), data.get('location',''), data.get('type','Full-time'), data['posted_by']))
        conn.commit()
        conn.close()
        return jsonify({'success': True})
    c.execute("SELECT j.*, u.name as poster FROM jobs j JOIN users u ON j.posted_by = u.id ORDER BY created_at DESC")
    jobs = [dict(row) for row in c.fetchall()]
    conn.close()
    return jsonify(jobs)

@app.route('/api/admin/pending', methods=['GET'])
def pending_alumni():
    conn = get_db()
    c = conn.cursor()
    c.execute("SELECT id, name, email, department, batch, phone, company, created_at FROM users WHERE role = 'alumni' AND status = 'pending'")
    pending = [dict(row) for row in c.fetchall()]
    conn.close()
    return jsonify(pending)

@app.route('/api/admin/approve/<int:user_id>', methods=['POST'])
def approve_alumni(user_id):
    conn = get_db()
    c = conn.cursor()
    c.execute("UPDATE users SET status = 'approved' WHERE id = ?", (user_id,))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/admin/stats', methods=['GET'])
def admin_stats():
    conn = get_db()
    c = conn.cursor()
    c.execute("SELECT COUNT(*) as c FROM users WHERE role = 'alumni' AND status = 'approved'")
    total = c.fetchone()['c']
    c.execute("SELECT COUNT(*) as c FROM users WHERE role = 'alumni' AND status = 'pending'")
    pending = c.fetchone()['c']
    c.execute("SELECT COUNT(*) as c FROM events")
    events = c.fetchone()['c']
    c.execute("SELECT COUNT(*) as c FROM jobs")
    jobs = c.fetchone()['c']
    conn.close()
    return jsonify({'total_alumni': total, 'pending': pending, 'events': events, 'jobs': jobs})

@app.route('/<path:path>')
def serve_static(path):
    return send_from_directory('static', path)

if __name__ == '__main__':
    init_db()
    import os
    port = int(os.environ.get('PORT', 5000))
    app.run(debug=False, host='0.0.0.0', port=port)
