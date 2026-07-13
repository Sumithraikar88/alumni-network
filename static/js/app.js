const API_URL = '';

function getUser() {
    const u = localStorage.getItem('user');
    return u ? JSON.parse(u) : null;
}

function setUser(user) {
    localStorage.setItem('user', JSON.stringify(user));
}

function logout() {
    localStorage.removeItem('user');
    window.location.href = '/login.html';
}

function updateNav() {
    const user = getUser();
    const nav = document.getElementById('nav-links');
    if (!nav) return;

    if (user) {
        let links = `<a href="/dashboard.html">Dashboard</a>
                     <a href="/directory.html">Directory</a>
                     <a href="/events.html">Events</a>
                     <a href="/jobs.html">Jobs</a>
                     <a href="/profile.html">Profile</a>`;
        if (user.role === 'admin') {
            links += `<a href="/admin.html">Admin</a>`;
        }
        links += `<button class="btn btn-outline" onclick="logout()">Logout</button>`;
        nav.innerHTML = links;
    } else {
        nav.innerHTML = `<a href="/login.html" class="btn btn-primary">Login</a>
                         <a href="/register.html" class="btn btn-outline">Register</a>`;
    }
}

async function api(endpoint, options = {}) {
    const res = await fetch(API_URL + endpoint, {
        headers: { 'Content-Type': 'application/json', ...options.headers },
        ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Request failed');
    return data;
}

function showAlert(id, message, type = 'success') {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `alert alert-${type}`;
    el.textContent = message;
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 4000);
}

document.addEventListener('DOMContentLoaded', updateNav);
