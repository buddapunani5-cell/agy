// Global state
let allReleases = [];
let currentFilter = 'All';
let searchQuery = '';

// DOM Elements
const feedContainer = document.getElementById('feed-container');
const refreshBtn = document.getElementById('refresh-btn');
const refreshSpinner = document.getElementById('refresh-spinner');
const searchInput = document.getElementById('search-input');
const filterTagsContainer = document.getElementById('filter-tags');
const tweetHistoryContainer = document.getElementById('tweet-history');
const cacheTimeEl = document.getElementById('cache-time');

// Modal Elements
const tweetModal = document.getElementById('tweet-modal');
const tweetTextarea = document.getElementById('tweet-textarea');
const charCount = document.getElementById('char-count');
const closeTweetModal = document.getElementById('close-tweet-modal');
const cancelTweetBtn = document.getElementById('cancel-tweet-btn');
const submitTweetBtn = document.getElementById('submit-tweet-btn');
const previewDate = document.getElementById('preview-date');
const previewType = document.getElementById('preview-type');
const previewText = document.getElementById('preview-text');

// Active release being tweeted
let activeRelease = null;

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
    fetchReleases();
    fetchTweetHistory();
    setupEventListeners();
});

// Event Listeners
function setupEventListeners() {
    refreshBtn.addEventListener('click', () => fetchReleases(true));
    
    searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase().strip();
        renderReleases();
    });
    
    // String strip helper
    if (!String.prototype.strip) {
        String.prototype.strip = function() { return this.trim(); };
    }
    
    // Close Modal events
    closeTweetModal.addEventListener('click', hideModal);
    cancelTweetBtn.addEventListener('click', hideModal);
    
    // Submit Tweet
    submitTweetBtn.addEventListener('click', postTweet);
    
    // Character Counter
    tweetTextarea.addEventListener('input', updateCharCount);
    
    // Close modal on escape
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && tweetModal.classList.contains('active')) {
            hideModal();
        }
    });
}

// Fetch Release Notes
async function fetchReleases(forceRefresh = false) {
    setLoading(true);
    try {
        const url = `/api/releases${forceRefresh ? '?refresh=true' : ''}`;
        const response = await fetch(url);
        const data = await response.json();
        
        if (data.success) {
            allReleases = data.releases;
            if (data.cached_at) {
                cacheTimeEl.textContent = `Last synced: ${data.cached_at}`;
            } else {
                cacheTimeEl.textContent = '';
            }
            buildFilterTabs();
            renderReleases();
            if (forceRefresh) {
                showToast('Release notes successfully updated!', 'success');
            }
        } else {
            showToast(`Error: ${data.error}`, 'error');
        }
    } catch (err) {
        showToast('Failed to fetch release notes from server.', 'error');
        console.error(err);
    } finally {
        setLoading(false);
    }
}

// Fetch Tweet Log History
async function fetchTweetHistory() {
    try {
        const response = await fetch('/api/tweets');
        const data = await response.json();
        if (data.success) {
            renderTweetHistory(data.tweets);
        }
    } catch (err) {
        console.error('Failed to load tweet log:', err);
    }
}

// Set loading state UI
function setLoading(isLoading) {
    if (isLoading) {
        refreshSpinner.style.display = 'inline-block';
        refreshBtn.disabled = true;
        feedContainer.innerHTML = `
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:5rem 0;color:var(--text-secondary);gap:1rem;">
                <div class="spinner" style="width:2.5rem;height:2.5rem;border-width:3px;border-top-color:var(--accent-blue)"></div>
                <div style="font-family:var(--font-heading);font-weight:600;font-size:1.1rem">Fetching BigQuery releases...</div>
            </div>
        `;
    } else {
        refreshSpinner.style.display = 'none';
        refreshBtn.disabled = false;
    }
}

// Extract unique types to build filter badges dynamically
function buildFilterTabs() {
    const types = new Set(allReleases.map(r => r.type));
    const uniqueTypes = ['All', ...Array.from(types).sort()];
    
    filterTagsContainer.innerHTML = '';
    
    uniqueTypes.forEach(type => {
        const badge = document.createElement('span');
        badge.className = `filter-badge ${type === currentFilter ? 'active' : ''}`;
        badge.textContent = type;
        badge.addEventListener('click', () => {
            document.querySelectorAll('.filter-badge').forEach(b => b.classList.remove('active'));
            badge.classList.add('active');
            currentFilter = type;
            renderReleases();
        });
        filterTagsContainer.appendChild(badge);
    });
}

// Render filtered and searched releases
function renderReleases() {
    // Filter logic
    const filtered = allReleases.filter(note => {
        const matchesType = currentFilter === 'All' || note.type === currentFilter;
        const matchesSearch = searchQuery === '' || 
            note.type.toLowerCase().includes(searchQuery) ||
            note.date.toLowerCase().includes(searchQuery) ||
            note.description_text.toLowerCase().includes(searchQuery);
        return matchesType && matchesSearch;
    });
    
    if (filtered.length === 0) {
        feedContainer.innerHTML = `
            <div class="empty-state" style="padding:4rem 2rem;">
                <p style="font-size:1.1rem;font-weight:500;margin-bottom:0.5rem;color:var(--text-primary)">No matching updates found</p>
                <p>Try refining your search filter or clear keywords.</p>
            </div>
        `;
        return;
    }
    
    // Group by Date
    const grouped = {};
    filtered.forEach(note => {
        if (!grouped[note.date]) {
            grouped[note.date] = [];
        }
        grouped[note.date].push(note);
    });
    
    feedContainer.innerHTML = '';
    
    // Sort dates descending (feed naturally is sorted, but grouping preserves order)
    const sortedDates = Object.keys(grouped);
    
    sortedDates.forEach((date, index) => {
        const groupEl = document.createElement('div');
        groupEl.className = 'release-group animate-fade-in';
        groupEl.style.animationDelay = `${index * 0.05}s`;
        
        const divider = document.createElement('div');
        divider.className = 'date-divider';
        divider.textContent = date;
        groupEl.appendChild(divider);
        
        grouped[date].forEach(note => {
            const card = document.createElement('div');
            card.className = 'release-card';
            card.setAttribute('data-type', note.type);
            
            card.innerHTML = `
                <div class="card-header">
                    <div class="badge-wrapper">
                        <span class="type-badge badge-${note.type}">${note.type}</span>
                    </div>
                    <span class="card-date">${note.date}</span>
                </div>
                <div class="card-body">
                    ${note.description_html}
                </div>
                <div class="card-actions">
                    <button class="btn btn-secondary btn-sm tweet-trigger" data-id="${note.id}">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="margin-right:2px">
                            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                        </svg>
                        Tweet
                    </button>
                </div>
            `;
            
            // Add event listener to the Tweet button
            card.querySelector('.tweet-trigger').addEventListener('click', () => {
                openComposer(note);
            });
            
            groupEl.appendChild(card);
        });
        
        feedContainer.appendChild(groupEl);
    });
}

// Render Tweet History in the Sidebar
function renderTweetHistory(tweets) {
    if (!tweets || tweets.length === 0) {
        tweetHistoryContainer.innerHTML = `
            <div class="empty-state">
                <p>No tweets posted yet.</p>
            </div>
        `;
        return;
    }
    
    tweetHistoryContainer.innerHTML = '';
    tweets.forEach(tweet => {
        const card = document.createElement('div');
        card.className = 'history-card';
        
        // Format timestamp
        const dateObj = new Date(tweet.shared_at);
        const formattedDate = dateObj.toLocaleDateString(undefined, { 
            month: 'short', 
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
        
        card.innerHTML = `
            <div class="history-meta">
                <span class="history-type-badge badge-${tweet.release_type}">${tweet.release_type}</span>
                <span>${tweet.release_date}</span>
            </div>
            <div class="history-text">${escapeHTML(tweet.tweet_text)}</div>
            <span class="history-date">Logged at ${formattedDate}</span>
        `;
        tweetHistoryContainer.appendChild(card);
    });
}

// Open Tweet Composer Modal
function openComposer(note) {
    activeRelease = note;
    
    // Clear and set modal values
    previewDate.textContent = note.date;
    previewType.textContent = note.type;
    previewType.className = `type-badge badge-${note.type}`;
    previewText.textContent = note.description_text;
    
    // Generate pre-composed tweet
    const hashtags = ` #BigQuery #GoogleCloud`;
    const header = `BigQuery [${note.date}] - ${note.type}:\n`;
    
    // Calculate length of header and hashtags
    const fixedLength = header.length + hashtags.length;
    const maxDescLength = 280 - fixedLength - 4; // 4 is for "..."
    
    let desc = note.description_text;
    if (desc.length > maxDescLength) {
        desc = desc.substring(0, maxDescLength).strip() + '...';
    }
    
    tweetTextarea.value = `${header}${desc}${hashtags}`;
    
    updateCharCount();
    
    tweetModal.classList.add('active');
}

// Close Modal
function hideModal() {
    tweetModal.classList.remove('active');
    activeRelease = null;
}

// Update character counter in composer
function updateCharCount() {
    const len = tweetTextarea.value.length;
    charCount.textContent = `${len}/280`;
    
    // Reset colors
    charCount.className = 'char-counter';
    submitTweetBtn.disabled = false;
    
    if (len > 280) {
        charCount.classList.add('error');
        submitTweetBtn.disabled = true;
    } else if (len > 250) {
        charCount.classList.add('warning');
    }
}

// Execute Tweet posting (Opens X Intent and log in local database)
async function postTweet() {
    if (!activeRelease) return;
    
    const tweetText = tweetTextarea.value;
    
    try {
        // 1. Post to local SQLite log database
        const logResponse = await fetch('/api/tweets', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                release_date: activeRelease.date,
                release_type: activeRelease.type,
                release_text: activeRelease.description_text,
                tweet_text: tweetText
            })
        });
        
        const logData = await logResponse.json();
        
        if (logData.success) {
            showToast('Tweet successfully logged!', 'success');
            fetchTweetHistory(); // Reload history log
            
            // 2. Open Twitter/X intent in new window
            const encodedText = encodeURIComponent(tweetText);
            const twitterUrl = `https://twitter.com/intent/tweet?text=${encodedText}`;
            window.open(twitterUrl, '_blank', 'width=550,height=420');
            
            hideModal();
        } else {
            showToast(`Log Error: ${logData.error}`, 'error');
        }
    } catch (err) {
        showToast('Failed to log tweet on server.', 'error');
        console.error(err);
    }
}

// Show Toast Alerts
function showToast(message, type = 'success') {
    // Check if container exists, if not create it
    let toastContainer = document.querySelector('.toast-container');
    if (!toastContainer) {
        toastContainer = document.createElement('div');
        toastContainer.className = 'toast-container';
        document.body.appendChild(toastContainer);
    }
    
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let icon = '';
    if (type === 'success') {
        icon = `
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="color:var(--accent-teal)">
                <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
        `;
    } else {
        icon = `
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="color:var(--accent-red)">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
        `;
    }
    
    toast.innerHTML = `
        ${icon}
        <span>${message}</span>
    `;
    
    toastContainer.appendChild(toast);
    
    // Auto remove toast
    setTimeout(() => {
        toast.style.animation = 'slideIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) reverse';
        setTimeout(() => {
            toast.remove();
            if (toastContainer.childNodes.length === 0) {
                toastContainer.remove();
            }
        }, 300);
    }, 4000);
}

// HTML Escaping Helper
function escapeHTML(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
