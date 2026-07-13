const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const db = require('./database');
const { authenticateToken, requireAdmin, JWT_SECRET } = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

// Multer config for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'public/uploads/'),
  filename: (req, file, cb) => cb(null, uuidv4() + path.extname(file.originalname))
});
const upload = multer({ storage });

// Ensure uploads directory exists
const fs = require('fs');
if (!fs.existsSync('public/uploads')) fs.mkdirSync('public/uploads', { recursive: true });

// ==================== AUTH ROUTES ====================

// Register
app.post('/api/register', (req, res) => {
  const { name, email, password, department, batch_year, current_company, designation, location, phone, bio } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ message: 'Name, email and password are required' });
  }

  const hash = bcrypt.hashSync(password, 10);

  db.run(
    `INSERT INTO users (name, email, password, department, batch_year, current_company, designation, location, phone, bio) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, email, hash, department, batch_year, current_company, designation, location, phone, bio],
    function(err) {
      if (err) {
        if (err.message.includes('UNIQUE constraint failed')) {
          return res.status(400).json({ message: 'Email already registered' });
        }
        return res.status(500).json({ message: 'Registration failed', error: err.message });
      }
      res.status(201).json({ message: 'Registration successful', userId: this.lastID });
    }
  );
});

// Login
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;

  db.get('SELECT * FROM users WHERE email = ?', [email], (err, user) => {
    if (err || !user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!bcrypt.compareSync(password, user.password)) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: user.id, name: user.name, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        batch_year: user.batch_year
      }
    });
  });
});

// Get current user
app.get('/api/me', authenticateToken, (req, res) => {
  db.get('SELECT id, name, email, role, department, batch_year, current_company, designation, location, phone, bio, profile_pic FROM users WHERE id = ?', 
    [req.user.id], (err, user) => {
      if (err || !user) return res.status(404).json({ message: 'User not found' });
      res.json(user);
    });
});

// Update profile
app.put('/api/profile', authenticateToken, (req, res) => {
  const { name, department, batch_year, current_company, designation, location, phone, bio } = req.body;

  db.run(
    `UPDATE users SET name=?, department=?, batch_year=?, current_company=?, designation=?, location=?, phone=?, bio=? WHERE id=?`,
    [name, department, batch_year, current_company, designation, location, phone, bio, req.user.id],
    function(err) {
      if (err) return res.status(500).json({ message: 'Update failed' });
      res.json({ message: 'Profile updated successfully' });
    }
  );
});

// Upload profile picture
app.post('/api/upload-profile', authenticateToken, upload.single('profile'), (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

  db.run('UPDATE users SET profile_pic = ? WHERE id = ?', [req.file.filename, req.user.id], function(err) {
    if (err) return res.status(500).json({ message: 'Upload failed' });
    res.json({ message: 'Profile picture updated', filename: req.file.filename });
  });
});

// ==================== ALUMNI ROUTES ====================

// Get all alumni (with filters)
app.get('/api/alumni', authenticateToken, (req, res) => {
  const { department, batch_year, search } = req.query;
  let sql = 'SELECT id, name, email, department, batch_year, current_company, designation, location, profile_pic FROM users WHERE role = "alumni" AND status = "active"';
  let params = [];

  if (department) { sql += ' AND department = ?'; params.push(department); }
  if (batch_year) { sql += ' AND batch_year = ?'; params.push(batch_year); }
  if (search) { sql += ' AND (name LIKE ? OR current_company LIKE ? OR designation LIKE ?)'; params.push(`%${search}%`, `%${search}%`, `%${search}%`); }

  sql += ' ORDER BY name';

  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ message: 'Failed to fetch alumni' });
    res.json(rows);
  });
});

// Get single alumni
app.get('/api/alumni/:id', authenticateToken, (req, res) => {
  db.get('SELECT id, name, email, department, batch_year, current_company, designation, location, phone, bio, profile_pic, created_at FROM users WHERE id = ? AND role = "alumni"', 
    [req.params.id], (err, user) => {
      if (err || !user) return res.status(404).json({ message: 'Alumni not found' });
      res.json(user);
    });
});

// Get departments & batch years for filters
app.get('/api/filters', authenticateToken, (req, res) => {
  db.all('SELECT DISTINCT department FROM users WHERE role = "alumni" AND department IS NOT NULL ORDER BY department', [], (err, depts) => {
    db.all('SELECT DISTINCT batch_year FROM users WHERE role = "alumni" AND batch_year IS NOT NULL ORDER BY batch_year DESC', [], (err2, years) => {
      res.json({ departments: depts.map(d => d.department), batch_years: years.map(y => y.batch_year) });
    });
  });
});

// ==================== EVENT ROUTES ====================

// Create event (admin only)
app.post('/api/events', authenticateToken, requireAdmin, (req, res) => {
  const { title, description, event_date, event_time, venue, category } = req.body;

  db.run(
    'INSERT INTO events (title, description, event_date, event_time, venue, organizer_id, category) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [title, description, event_date, event_time, venue, req.user.id, category],
    function(err) {
      if (err) return res.status(500).json({ message: 'Failed to create event' });
      res.status(201).json({ message: 'Event created', eventId: this.lastID });
    }
  );
});

// Get all events
app.get('/api/events', authenticateToken, (req, res) => {
  db.all(`
    SELECT e.*, u.name as organizer_name,
    (SELECT COUNT(*) FROM rsvps WHERE event_id = e.id) as rsvp_count
    FROM events e 
    LEFT JOIN users u ON e.organizer_id = u.id 
    ORDER BY e.event_date DESC
  `, [], (err, rows) => {
    if (err) return res.status(500).json({ message: 'Failed to fetch events' });
    res.json(rows);
  });
});

// Get single event
app.get('/api/events/:id', authenticateToken, (req, res) => {
  db.get(`
    SELECT e.*, u.name as organizer_name,
    (SELECT COUNT(*) FROM rsvps WHERE event_id = e.id) as rsvp_count
    FROM events e 
    LEFT JOIN users u ON e.organizer_id = u.id 
    WHERE e.id = ?
  `, [req.params.id], (err, event) => {
    if (err || !event) return res.status(404).json({ message: 'Event not found' });

    // Check if current user has RSVP'd
    db.get('SELECT * FROM rsvps WHERE event_id = ? AND user_id = ?', [req.params.id, req.user.id], (err2, rsvp) => {
      event.user_rsvp = rsvp ? rsvp.response : null;
      res.json(event);
    });
  });
});

// RSVP to event
app.post('/api/events/:id/rsvp', authenticateToken, (req, res) => {
  const { response } = req.body; // 'going' or 'not_going'

  db.run(
    'INSERT OR REPLACE INTO rsvps (event_id, user_id, response) VALUES (?, ?, ?)',
    [req.params.id, req.user.id, response || 'going'],
    function(err) {
      if (err) return res.status(500).json({ message: 'RSVP failed' });
      res.json({ message: 'RSVP recorded' });
    }
  );
});

// Delete event (admin only)
app.delete('/api/events/:id', authenticateToken, requireAdmin, (req, res) => {
  db.run('DELETE FROM events WHERE id = ?', [req.params.id], function(err) {
    if (err) return res.status(500).json({ message: 'Delete failed' });
    res.json({ message: 'Event deleted' });
  });
});

// ==================== JOB ROUTES ====================

// Post job (any alumni)
app.post('/api/jobs', authenticateToken, (req, res) => {
  const { title, company, location, description, requirements, salary_range, job_type } = req.body;

  db.run(
    'INSERT INTO jobs (title, company, location, description, requirements, salary_range, job_type, posted_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [title, company, location, description, requirements, salary_range, job_type, req.user.id],
    function(err) {
      if (err) return res.status(500).json({ message: 'Failed to post job' });
      res.status(201).json({ message: 'Job posted', jobId: this.lastID });
    }
  );
});

// Get all jobs
app.get('/api/jobs', authenticateToken, (req, res) => {
  const { search, job_type } = req.query;
  let sql = `
    SELECT j.*, u.name as posted_by_name, u.profile_pic 
    FROM jobs j 
    LEFT JOIN users u ON j.posted_by = u.id 
    WHERE j.status = 'active'
  `;
  let params = [];

  if (search) { sql += ' AND (j.title LIKE ? OR j.company LIKE ? OR j.location LIKE ?)'; params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  if (job_type) { sql += ' AND j.job_type = ?'; params.push(job_type); }

  sql += ' ORDER BY j.created_at DESC';

  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ message: 'Failed to fetch jobs' });
    res.json(rows);
  });
});

// Get single job
app.get('/api/jobs/:id', authenticateToken, (req, res) => {
  db.get(`
    SELECT j.*, u.name as posted_by_name, u.email as posted_by_email 
    FROM jobs j 
    LEFT JOIN users u ON j.posted_by = u.id 
    WHERE j.id = ?
  `, [req.params.id], (err, job) => {
    if (err || !job) return res.status(404).json({ message: 'Job not found' });
    res.json(job);
  });
});

// Apply for job
app.post('/api/jobs/:id/apply', authenticateToken, upload.single('resume'), (req, res) => {
  db.run(
    'INSERT INTO applications (job_id, user_id, resume_path) VALUES (?, ?, ?)',
    [req.params.id, req.user.id, req.file ? req.file.filename : null],
    function(err) {
      if (err) return res.status(500).json({ message: 'Application failed' });
      res.json({ message: 'Application submitted' });
    }
  );
});

// Delete job (admin or poster)
app.delete('/api/jobs/:id', authenticateToken, (req, res) => {
  db.get('SELECT posted_by FROM jobs WHERE id = ?', [req.params.id], (err, job) => {
    if (!job) return res.status(404).json({ message: 'Job not found' });
    if (req.user.role !== 'admin' && job.posted_by !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized' });
    }
    db.run('UPDATE jobs SET status = "closed" WHERE id = ?', [req.params.id], function(err2) {
      if (err2) return res.status(500).json({ message: 'Delete failed' });
      res.json({ message: 'Job removed' });
    });
  });
});

// ==================== ADMIN ROUTES ====================

// Get dashboard stats
app.get('/api/admin/stats', authenticateToken, requireAdmin, (req, res) => {
  db.get('SELECT COUNT(*) as total_users FROM users WHERE role = "alumni"', [], (err, users) => {
    db.get('SELECT COUNT(*) as total_events FROM events', [], (err2, events) => {
      db.get('SELECT COUNT(*) as total_jobs FROM jobs WHERE status = "active"', [], (err3, jobs) => {
        db.get('SELECT COUNT(*) as total_rsvps FROM rsvps', [], (err4, rsvps) => {
          res.json({
            total_alumni: users.total_users,
            total_events: events.total_events,
            active_jobs: jobs.total_jobs,
            total_rsvps: rsvps.total_rsvps
          });
        });
      });
    });
  });
});

// Get all users (admin)
app.get('/api/admin/users', authenticateToken, requireAdmin, (req, res) => {
  db.all('SELECT id, name, email, role, department, batch_year, status, created_at FROM users ORDER BY created_at DESC', [], (err, rows) => {
    if (err) return res.status(500).json({ message: 'Failed to fetch users' });
    res.json(rows);
  });
});

// Approve/reject alumni (admin)
app.put('/api/admin/users/:id/status', authenticateToken, requireAdmin, (req, res) => {
  const { status } = req.body;
  db.run('UPDATE users SET status = ? WHERE id = ?', [status, req.params.id], function(err) {
    if (err) return res.status(500).json({ message: 'Update failed' });
    res.json({ message: 'User status updated' });
  });
});

// ==================== SERVE FRONTEND ====================

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/:page', (req, res) => {
  const page = req.params.page;
  const validPages = ['login.html', 'register.html', 'dashboard.html', 'alumni.html', 'events.html', 'jobs.html', 'profile.html', 'admin.html'];
  if (validPages.includes(page + '.html') || validPages.includes(page)) {
    res.sendFile(path.join(__dirname, 'public', page.endsWith('.html') ? page : page + '.html'));
  } else {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
});

app.listen(PORT, () => {
  console.log(`\n🎓 Alumni Network Server running on http://localhost:${PORT}`);
  console.log(`📁 Database: alumni.db`);
  console.log(`👤 Default Admin: admin@college.edu / admin123\n`);
});
