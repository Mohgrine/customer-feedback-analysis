document.addEventListener('DOMContentLoaded', async () => {
    try {
        const data = await fetchData();
        if (!data) return;
        
        // Initialize filters
        setupFilters(data);
        
        // Initial render
        renderDashboard(data);
        
        // Set up filter event listeners
        setupFilterListeners(data);
    } catch (error) {
        document.getElementById('comments-container').innerHTML = 
            `<div class="loading">
                <div style="color: var(--negative);">Error loading data:</div>
                <div style="margin-top: 0.5rem; font-family: monospace;">${error.message}</div>
            </div>`;
        console.error('Data fetch error:', error);
    }
});

async function fetchData() {
    try {
        const response = await fetch('../backend/data.json');
        if (!response.ok) throw new Error('Failed to load data');
        
        const data = await response.json();
        updateLastUpdated(data.last_run);
        return data;
    } catch (error) {
        throw new Error(`Network error: ${error.message}`);
    }
}

function updateLastUpdated(timestamp) {
    if (!timestamp) {
        document.getElementById('last-updated').textContent = 'Last updated: Never';
        return;
    }
    
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;
    
    let timeStr;
    const minutes = Math.floor(diff / 60000);
    
    if (minutes < 60) {
        timeStr = `${minutes} minute${minutes !== 1 ? 's' : ''} ago`;
    } else {
        const hours = Math.floor(minutes / 60);
        if (hours < 24) {
            timeStr = `${hours} hour${hours !== 1 ? 's' : ''} ago`;
        } else {
            const days = Math.floor(hours / 24);
            timeStr = `${days} day${days !== 1 ? 's' : ''} ago`;
        }
    }
    
    document.getElementById('last-updated').innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="18" height="18">
            <path d="M12 2C6.47 2 2 6.47 2 12C2 17.53 6.47 22 12 22C17.53 22 22 17.53 22 12C22 6.47 17.53 2 12 2ZM12 19C7.58 19 4 15.42 4 11C4 6.58 7.58 3 12 3C16.42 3 20 6.58 20 11C20 15.42 16.42 19 12 19ZM15 12H9V10H15V12Z" fill="currentColor"/>
        </svg>
        Last updated: ${timeStr}
    `;
}

function setupFilters(data) {
    // Generate problem filters
    const problemSet = new Set();
    const telecomProblems = [
        'network', 'coverage', 'billing', 
        'customer service', 'pricing', 
        'internet speed', 'outages'
    ];
    
    // Collect all problems from posts and comments
    data.posts.forEach(post => {
        post.problems.forEach(p => problemSet.add(p));
        post.comments_data.forEach(c => c.problems.forEach(p => problemSet.add(p)));
    });
    
    // Only include relevant telecom problems
    const relevantProblems = Array.from(problemSet).filter(p => 
        telecomProblems.some(tp => p.toLowerCase().includes(tp))
    );
    
    const problemFilters = document.getElementById('problem-filters');
    
    // Sort by frequency
    const problemCounts = {};
    data.posts.forEach(post => {
        post.problems.forEach(p => {
            if (relevantProblems.includes(p)) problemCounts[p] = (problemCounts[p] || 0) + 1;
        });
        post.comments_data.forEach(c => {
            c.problems.forEach(p => {
                if (relevantProblems.includes(p)) problemCounts[p] = (problemCounts[p] || 0) + 1;
            });
        });
    });
    
    const sortedProblems = relevantProblems.sort((a, b) => 
        (problemCounts[b] || 0) - (problemCounts[a] || 0)
    );
    
    // Create filter elements
    sortedProblems.forEach(problem => {
        const count = problemCounts[problem] || 0;
        problemFilters.innerHTML += `
            <label class="filter-option">
                <input type="checkbox" name="problem" value="${problem}" checked>
                <span class="problem-tag ${problem.replace(' ', '-')}" title="${count} mentions">
                    ${capitalizeFirst(problem)} (${count})
                </span>
            </label>
        `;
    });
    
    // If no problems found, add a message
    if (sortedProblems.length === 0) {
        problemFilters.innerHTML = `
            <div style="color: #64748b; padding: 0.5rem; grid-column: 1/-1;">
                No specific problems detected in the data
            </div>
        `;
    }
}

function setupFilterListeners(data) {
    // Company pills
    document.querySelectorAll('.company-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            pill.classList.toggle('active');
            applyFilters(data);
        });
    });
    
    // Date range
    document.querySelectorAll('input[name="date"]').forEach(radio => {
        radio.addEventListener('change', () => applyFilters(data));
    });
    
    // Sentiment filters
    document.querySelectorAll('input[name="sentiment"]').forEach(checkbox => {
        checkbox.addEventListener('change', () => applyFilters(data));
    });
    
    // Problem filters
    document.querySelectorAll('input[name="problem"]').forEach(checkbox => {
        checkbox.addEventListener('change', () => applyFilters(data));
    });
    
    // Comments sort
    document.getElementById('comments-sort').addEventListener('change', () => {
        const data = fetchData().then(data => {
            if (data) applyFilters(data);
        });
    });
}

function renderDashboard(data) {
    // Process all data
    const allComments = [];
    const allPosts = [];
    
    data.posts.forEach(post => {
        allPosts.push({
            ...post,
            source: extractCompanyFromUrl(post.url)
        });
        
        post.comments_data.forEach(comment => {
            allComments.push({
                ...comment,
                post: post,
                source: extractCompanyFromUrl(post.url)
            });
        });
    });
    
    // Update summary stats
    const sentimentCounts = { positive: 0, negative: 0, neutral: 0 };
    const companySentiment = {
        ooredoo: { positive: 0, negative: 0, neutral: 0, total: 0 },
        djezzy: { positive: 0, negative: 0, neutral: 0, total: 0 },
        mobilis: { positive: 0, negative: 0, neutral: 0, total: 0 }
    };
    
    allComments.forEach(comment => {
        sentimentCounts[comment.sentiment]++;
        
        if (companySentiment[comment.source]) {
            companySentiment[comment.source][comment.sentiment]++;
            companySentiment[comment.source].total++;
        }
    });
    
    // Update DOM elements
    document.getElementById('positive-count').textContent = formatNumber(sentimentCounts.positive);
    document.getElementById('negative-count').textContent = formatNumber(sentimentCounts.negative);
    document.getElementById('neutral-count').textContent = formatNumber(sentimentCounts.neutral);
    
    // Render charts
    renderSentimentChart(data, allComments);
    renderTrendChart(data, allComments);
    renderProblemsChart(data, allComments);
    renderCompanyChart(data, companySentiment);
    renderCommentsTable(data, allComments);
}

function renderSentimentChart(data, comments) {
    // Prepare data by company
    const companyData = {
        ooredoo: { positive: 0, negative: 0, neutral: 0 },
        djezzy: { positive: 0, negative: 0, neutral: 0 },
        mobilis: { positive: 0, negative: 0, neutral: 0 }
    };
    
    comments.forEach(comment => {
        if (companyData[comment.source]) {
            companyData[comment.source][comment.sentiment]++;
        }
    });
    
    const ctx = document.getElementById('sentimentChart').getContext('2d');
    
    // Calculate totals for each company
    const companyTotals = {};
    Object.keys(companyData).forEach(company => {
        companyTotals[company] = 
            companyData[company].positive + 
            companyData[company].negative + 
            companyData[company].neutral;
    });
    
    // Create dataset with percentages
    const datasets = [{
        label: 'Positive',
        data: [
            companyTotals.ooredoo ? (companyData.ooredoo.positive / companyTotals.ooredoo) * 100 : 0,
            companyTotals.djezzy ? (companyData.djezzy.positive / companyTotals.djezzy) * 100 : 0,
            companyTotals.mobilis ? (companyData.mobilis.positive / companyTotals.mobilis) * 100 : 0
        ],
        backgroundColor: 'rgba(16, 185, 129, 0.7)',
        borderColor: 'rgba(16, 185, 129, 1)',
        borderWidth: 1
    }, {
        label: 'Neutral',
        data: [
            companyTotals.ooredoo ? (companyData.ooredoo.neutral / companyTotals.ooredoo) * 100 : 0,
            companyTotals.djezzy ? (companyData.djezzy.neutral / companyTotals.djezgy) * 100 : 0,
            companyTotals.mobilis ? (companyData.mobilis.neutral / companyTotals.mobilis) * 100 : 0
        ],
        backgroundColor: 'rgba(148, 163, 184, 0.7)',
        borderColor: 'rgba(148, 163, 184, 1)',
        borderWidth: 1
    }, {
        label: 'Negative',
        data: [
            companyTotals.ooredoo ? (companyData.ooredoo.negative / companyTotals.ooredoo) * 100 : 0,
            companyTotals.djezzy ? (companyData.djezzy.negative / companyTotals.djezzy) * 100 : 0,
            companyTotals.mobilis ? (companyData.mobilis.negative / companyTotals.mobilis) * 100 : 0
        ],
        backgroundColor: 'rgba(239, 68, 68, 0.7)',
        borderColor: 'rgba(239, 68, 68, 1)',
        borderWidth: 1
    }];
    
    new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Ooredoo', 'Djezzy', 'Mobilis'],
            datasets: datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    max: 100,
                    ticks: {
                        callback: function(value) {
                            return value + '%';
                        }
                    }
                }
            },
            plugins: {
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            return `${context.dataset.label}: ${context.parsed.y.toFixed(1)}%`;
                        }
                    }
                },
                legend: {
                    position: 'top'
                }
            }
        }
    });
}

function renderTrendChart(data, comments) {
    // Group comments by date and sentiment
    const dailyData = {};
    
    comments.forEach(comment => {
        const date = new Date(comment.timestamp).toISOString().split('T')[0];
        if (!dailyData[date]) {
            dailyData[date] = { positive: 0, negative: 0, neutral: 0, total: 0 };
        }
        
        dailyData[date][comment.sentiment]++;
        dailyData[date].total++;
    });
    
    // Sort dates
    const sortedDates = Object.keys(dailyData).sort();
    
    // Calculate daily percentages
    const positiveData = [];
    const negativeData = [];
    const neutralData = [];
    
    sortedDates.forEach(date => {
        const day = dailyData[date];
        positiveData.push(day.positive / day.total * 100);
        negativeData.push(day.negative / day.total * 100);
        neutralData.push(day.neutral / day.total * 100);
    });
    
    const ctx = document.getElementById('trendChart').getContext('2d');
    
    new Chart(ctx, {
        type: 'line',
        data: {
            labels: sortedDates,
            datasets: [
                {
                    label: 'Positive',
                    data: positiveData,
                    borderColor: 'rgba(16, 185, 129, 1)',
                    backgroundColor: 'rgba(16, 185, 129, 0.1)',
                    tension: 0.3,
                    fill: true
                },
                {
                    label: 'Neutral',
                    data: neutralData,
                    borderColor: 'rgba(148, 163, 184, 1)',
                    backgroundColor: 'rgba(148, 163, 184, 0.1)',
                    tension: 0.3,
                    fill: true
                },
                {
                    label: 'Negative',
                    data: negativeData,
                    borderColor: 'rgba(239, 68, 68, 1)',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    tension: 0.3,
                    fill: true
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    max: 100,
                    ticks: {
                        callback: function(value) {
                            return value + '%';
                        }
                    }
                },
                x: {
                    type: 'time',
                    time: {
                        unit: sortedDates.length > 30 ? 'week' : 'day'
                    }
                }
            },
            plugins: {
                tooltip: {
                    mode: 'index',
                    intersect: false,
                    callbacks: {
                        label: function(context) {
                            return `${context.dataset.label}: ${context.parsed.y.toFixed(1)}%`;
                        }
                    }
                }
            }
        }
    });
}

function renderProblemsChart(data, comments) {
    // Count problem occurrences
    const problemCounts = {};
    const telecomProblems = [
        'network', 'coverage', 'billing', 
        'customer service', 'pricing', 
        'internet speed', 'outages'
    ];
    
    comments.forEach(comment => {
        comment.problems.forEach(problem => {
            // Normalize problem to telecom categories
            const normalized = telecomProblems.find(tp => 
                problem.toLowerCase().includes(tp)
            ) || problem;
            
            problemCounts[normalized] = (problemCounts[normalized] || 0) + 1;
        });
    });
    
    // Sort by count
    const sortedProblems = Object.entries(problemCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 7);
    
    const labels = sortedProblems.map(p => capitalizeFirst(p[0]));
    const dataValues = sortedProblems.map(p => p[1]);
    
    const ctx = document.getElementById('problemsChart').getContext('2d');
    
    new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Number of Mentions',
                data: dataValues,
                backgroundColor: labels.map(label => {
                    const l = label.toLowerCase();
                    if (l.includes('network') || l.includes('coverage') || l.includes('speed') || l.includes('outage')) {
                        return 'rgba(59, 130, 246, 0.7)';
                    } else if (l.includes('billing') || l.includes('pricing')) {
                        return 'rgba(236, 72, 153, 0.7)';
                    } else {
                        return 'rgba(234, 179, 8, 0.7)';
                    }
                }),
                borderColor: labels.map(label => {
                    const l = label.toLowerCase();
                    if (l.includes('network') || l.includes('coverage') || l.includes('speed') || l.includes('outage')) {
                        return 'rgba(59, 130, 246, 1)';
                    } else if (l.includes('billing') || l.includes('pricing')) {
                        return 'rgba(236, 72, 153, 1)';
                    } else {
                        return 'rgba(234, 179, 8, 1)';
                    }
                }),
                borderWidth: 1
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: false
                }
            },
            scales: {
                x: {
                    beginAtZero: true,
                    ticks: {
                        callback: function(value) {
                            if (Number.isInteger(value)) {
                                return value;
                            }
                        }
                    }
                }
            }
        }
    });
}

function renderCompanyChart(data, companySentiment) {
    const labels = ['Ooredoo', 'Djezzy', 'Mobilis'];
    const totalComments = [
        companySentiment.ooredoo.total,
        companySentiment.djezzy.total,
        companySentiment.mobilis.total
    ];
    
    const positivePercentages = [
        companySentiment.ooredoo.total ? (companySentiment.ooredoo.positive / companySentiment.ooredoo.total) * 100 : 0,
        companySentiment.djezzy.total ? (companySentiment.djezzy.positive / companySentiment.djezzy.total) * 100 : 0,
        companySentiment.mobilis.total ? (companySentiment.mobilis.positive / companySentiment.mobilis.total) * 100 : 0
    ];
    
    const negativePercentages = [
        companySentiment.ooredoo.total ? (companySentiment.ooredoo.negative / companySentiment.ooredoo.total) * 100 : 0,
        companySentiment.djezzy.total ? (companySentiment.djezzy.negative / companySentiment.djezzy.total) * 100 : 0,
        companySentiment.mobilis.total ? (companySentiment.mobilis.negative / companySentiment.mobilis.total) * 100 : 0
    ];
    
    const ctx = document.getElementById('companyChart').getContext('2d');
    
    new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Positive Sentiment',
                    data: positivePercentages,
                    backgroundColor: 'rgba(16, 185, 129, 0.7)',
                    borderColor: 'rgba(16, 185, 129, 1)',
                    borderWidth: 1
                },
                {
                    label: 'Negative Sentiment',
                    data: negativePercentages,
                    backgroundColor: 'rgba(239, 68, 68, 0.7)',
                    borderColor: 'rgba(239, 68, 68, 1)',
                    borderWidth: 1
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    max: 100,
                    ticks: {
                        callback: function(value) {
                            return value + '%';
                        }
                    }
                }
            },
            plugins: {
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            const total = totalComments[context.dataIndex];
                            return `${context.dataset.label}: ${context.parsed.y.toFixed(1)}% (${Math.round(total * context.parsed.y / 100)} of ${total})`;
                        }
                    }
                }
            }
        }
    });
}

function renderCommentsTable(data, comments) {
    // Apply initial filters
    const filteredComments = applyFiltersInternal(data, comments);
    
    // Sort comments
    const sortMethod = document.getElementById('comments-sort').value;
    const sortedComments = sortComments(filteredComments, sortMethod);
    
    // Render table
    const container = document.getElementById('comments-container');
    let html = `
        <table>
            <thead>
                <tr>
                    <th>Company</th>
                    <th>Comment</th>
                    <th>Sentiment</th>
                    <th>Problems</th>
                    <th>Posted</th>
                    <th>Likes</th>
                </tr>
            </thead>
            <tbody>
    `;
    
    const displayComments = sortedComments.slice(0, 50);
    
    if (displayComments.length === 0) {
        html += `
            <tr>
                <td colspan="6" style="text-align: center; padding: 2rem; color: #64748b;">
                    No comments match the current filters
                </td>
            </tr>
        `;
    } else {
        displayComments.forEach(comment => {
            const problemTags = comment.problems.length 
                ? comment.problems.map(p => 
                    `<span class="problem-tag ${p.replace(' ', '-')}">${capitalizeFirst(p)}</span>`).join('')
                : '<span class="problem-tag" style="background:#cbd5e1; color:#475569">None</span>';
            
            html += `
                <tr class="comment-row">
                    <td>
                        <span class="company-pill ${comment.source}" style="padding: 0.25rem 0.75rem; font-size: 0.85rem; font-weight: 500; width: auto;">
                            ${capitalizeFirst(comment.source)}
                        </span>
                    </td>
                    <td class="comment-text" title="${escapeHtml(comment.text)}">
                        ${truncateText(comment.text, 100)}
                    </td>
                    <td>
                        <span class="sentiment-badge ${comment.sentiment}">
                            ${getSentimentIcon(comment.sentiment)}
                            ${capitalizeFirst(comment.sentiment)}
                        </span>
                    </td>
                    <td>${problemTags}</td>
                    <td>${formatRelativeTime(comment.timestamp)}</td>
                    <td>
                        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" style="color: var(--positive); margin-right: 0.25rem;">
                            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"></path>
                        </svg>
                        ${formatNumber(comment.likesCount)}
                    </td>
                </tr>
            `;
        });
    }
    
    html += `</tbody></table>`;
    
    // Add pagination info
    if (displayComments.length < filteredComments.length) {
        html += `
            <div style="margin-top: 1rem; color: #64748b; text-align: center;">
                Showing 50 of ${filteredComments.length} matching comments
            </div>
        `;
    }
    
    container.innerHTML = html;
}

function applyFilters(data) {
    fetchData().then(data => {
        if (!data) return;
        
        // Get all comments
        const allComments = [];
        data.posts.forEach(post => {
            post.comments_data.forEach(comment => {
                allComments.push({
                    ...comment,
                    post: post,
                    source: extractCompanyFromUrl(post.url)
                });
            });
        });
        
        // Apply filters and re-render
        const filteredComments = applyFiltersInternal(data, allComments);
        renderCommentsTable(data, filteredComments);
    });
}

function applyFiltersInternal(data, comments) {
    const companyFilters = Array.from(
        document.querySelectorAll('.company-pill.active')
    ).map(pill => pill.dataset.company);
    
    const sentimentFilters = Array.from(
        document.querySelectorAll('input[name="sentiment"]:checked')
    ).map(el => el.value);
    
    const problemFilters = Array.from(
        document.querySelectorAll('input[name="problem"]:checked')
    ).map(el => el.value);
    
    const dateRange = document.querySelector('input[name="date"]:checked').value;
    
    // Filter by company
    let filtered = comments.filter(comment => 
        companyFilters.includes(comment.source)
    );
    
    // Filter by sentiment
    filtered = filtered.filter(comment => 
        sentimentFilters.includes(comment.sentiment)
    );
    
    // Filter by problem
    if (problemFilters.length > 0) {
        filtered = filtered.filter(comment => 
            comment.problems.some(p => problemFilters.includes(p))
        );
    }
    
    // Filter by date
    const now = new Date();
    let startDate;
    
    switch(dateRange) {
        case '24h':
            startDate = new Date(now - 24 * 60 * 60 * 1000);
            break;
        case '7d':
            startDate = new Date(now - 7 * 24 * 60 * 60 * 1000);
            break;
        case '30d':
            startDate = new Date(now - 30 * 24 * 60 * 60 * 1000);
            break;
        default: // 'all'
            startDate = new Date(0); // Very far back
    }
    
    filtered = filtered.filter(comment => {
        const commentDate = new Date(comment.timestamp);
        return commentDate >= startDate;
    });
    
    return filtered;
}

function sortComments(comments, method) {
    switch(method) {
        case 'newest':
            return comments.sort((a, b) => 
                new Date(b.timestamp) - new Date(a.timestamp)
            );
        case 'oldest':
            return comments.sort((a, b) => 
                new Date(a.timestamp) - new Date(b.timestamp)
            );
        case 'positive':
            return comments.sort((a, b) => {
                if (a.sentiment === 'positive' && b.sentiment !== 'positive') return -1;
                if (a.sentiment !== 'positive' && b.sentiment === 'positive') return 1;
                return new Date(b.timestamp) - new Date(a.timestamp);
            });
        case 'negative':
            return comments.sort((a, b) => {
                if (a.sentiment === 'negative' && b.sentiment !== 'negative') return -1;
                if (a.sentiment !== 'negative' && b.sentiment === 'negative') return 1;
                return new Date(b.timestamp) - new Date(a.timestamp);
            });
        default:
            return comments;
    }
}

// Helper functions
function extractCompanyFromUrl(url) {
    if (url.includes('ooredoo')) return 'ooredoo';
    if (url.includes('djezzy')) return 'djezzy';
    if (url.includes('mobilis')) return 'mobilis';
    return 'unknown';
}

function capitalizeFirst(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function formatNumber(num) {
    if (num >= 1000) {
        return (num / 1000).toFixed(1) + 'k';
    }
    return num.toString();
}

function truncateText(text, maxLength) {
    if (!text) return '';
    return text.length > maxLength 
        ? text.substring(0, maxLength) + '...' 
        : text;
}

function formatRelativeTime(timestamp) {
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;
    
    const seconds = Math.floor(diff / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    
    return date.toLocaleDateString();
}

function getSentimentIcon(sentiment) {
    switch(sentiment) {
        case 'positive':
            return `<svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                <path d="M12 2C6.48 2 2 6.48 2 12C2 17.52 6.48 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2ZM10 16.5L6 12.5L7.41 11.09L10 13.67L16.59 7.09L18 8.5L10 16.5Z" />
            </svg>`;
        case 'negative':
            return `<svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                <path d="M12 2C6.48 2 2 6.48 2 12C2 17.52 6.48 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2ZM14.59 8L12 10.59L9.41 8L8 9.41L10.59 12L8 14.59L9.41 16L12 13.41L14.59 16L16 14.59L13.41 12L16 9.41L14.59 8Z" />
            </svg>`;
        case 'neutral':
            return `<svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                <path d="M12 2C6.48 2 2 6.48 2 12C2 17.52 6.48 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2ZM12 17C9.24 17 7 14.76 7 12C7 9.24 9.24 7 12 7C14.76 7 17 9.24 17 12C17 14.76 14.76 17 12 17ZM11 11H13V13H11V11Z" />
            </svg>`;
        default:
            return '';
    }
}

function escapeHtml(unsafe) {
    if (!unsafe) return '';
    return unsafe
        .replace(/&/g, "&amp;")
        .replace(/</g, "<")
        .replace(/>/g, ">")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}