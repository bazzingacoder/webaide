import { postText, postTextForX, shareOnFacebook, shareOnLinkedIn, shareOnX, SITE } from './lib/share.mjs';

document.addEventListener('DOMContentLoaded', async () => {
    
    //================================================================
    // ELEMENT SELECTORS
    //================================================================
    const themeToggleBtn = document.getElementById('theme-toggle');
    const htmlEl = document.documentElement;
    const skeletonLoader = document.getElementById('skeleton-loader');
    const resourcesContainer = document.getElementById('resources');
    const searchInput = document.getElementById('search-input');
    const clearSearchBtn = document.getElementById('clear-search-btn');
    const suggestionsList = document.getElementById('suggestions-list');
    const announcer = document.getElementById('announcer');
    const backToTopButton = document.getElementById('back-to-top');
    const filterContainer = document.getElementById('filter-container');
    const modal = document.getElementById('feedback-modal');
    const favoritesToggle = document.getElementById('favorites-toggle');
    const resultCount = document.getElementById('result-count');
    const closeModalBtn = document.getElementById('close-feedback-modal-btn');
    const submissionTypeRadios = document.querySelectorAll('input[name="submission-type"]');
    const feedbackFields = document.getElementById('feedback-fields');
    const resourceFields = document.getElementById('resource-fields');
    const resourceCategorySelect = document.getElementById('resource-category');
    const noResultsMessage = document.getElementById('no-results-message');
    
    const viewToggleBtn = document.getElementById('view-toggle');
    
    //================================================================
    // STATE VARIABLES
    //================================================================
    let allResourceData = [];
    let allCategories = [];
    let favoriteResources = new Set();
    const activeFilters = {
        categories: new Set(),
        showFavorites: false
    };
    let activeSuggestionIndex = -1;
    let activeViewMode = localStorage.getItem('webaide_view_mode') || 'grid';
 
    //================================================================
    // SAFE OUTPUT HELPERS
    //================================================================
    // Resource text comes from public submissions, so escape it before using it in HTML.
    function escapeHTML(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[char]));
    }

    // Only allow web links, so a "javascript:" address can never be opened.
    function safeURL(value) {
        try {
            return ['http:', 'https:'].includes(new URL(value).protocol) ? value : '#';
        } catch {
            return '#';
        }
    }

    //================================================================
    // TOAST NOTIFICATIONS
    //================================================================
    function showToast(message, type = 'success') {
        const toastContainer = document.getElementById('toast-container');
        if (!toastContainer) return;

        const toast = document.createElement('div');
        toast.className = `toast-msg ${type}`;
        
        toast.textContent = message;
        toastContainer.appendChild(toast);

        // Screen reader announcer notification
        announcer.textContent = message;

        // Sharing opens another tab, so only count the time this page is in view.
        const removeLater = () => setTimeout(() => {
            if (document.hidden) document.addEventListener('visibilitychange', removeLater, { once: true });
            else toast.remove();
        }, 5000);
        removeLater();
    }

    //================================================================
    // VIEW SWITCHER MANAGEMENT
    //================================================================
    function showViewMode() {
        const isList = activeViewMode === 'list';
        viewToggleBtn.querySelector('span').textContent = isList ? 'Grid view' : 'List view';
        viewToggleBtn.querySelectorAll('[data-view-icon]').forEach(icon => {
            icon.classList.toggle('hidden', icon.dataset.viewIcon !== activeViewMode);
        });
        resourcesContainer.classList.toggle('list-view', isList);
    }

    function initializeViewMode() {
        showViewMode();
        viewToggleBtn.addEventListener('click', () => {
            activeViewMode = activeViewMode === 'list' ? 'grid' : 'list';
            localStorage.setItem('webaide_view_mode', activeViewMode);
            showViewMode();
            announcer.textContent = `Showing resources in ${activeViewMode} view.`;
        });
    }

    //================================================================
    // FAVORITES MANAGEMENT
    //================================================================
    // Favorites are stored by resource ID. The older list, stored by URL, is
    // read once to carry favorites over and is left untouched.
    function loadFavorites() {
        const readList = key => {
            try {
                const list = JSON.parse(localStorage.getItem(key));
                return Array.isArray(list) ? list : null;
            } catch {
                return null;
            }
        };

        const storedIds = readList('webaide_favorites_v2');
        if (storedIds) {
            const knownIds = new Set(allResourceData.map(item => item.id));
            favoriteResources = new Set(storedIds.filter(id => knownIds.has(id)));
            return;
        }

        const oldURLs = new Set(readList('webaide_favorites') || []);
        if (oldURLs.size > 0) {
            favoriteResources = new Set(allResourceData.filter(item => oldURLs.has(item.URL)).map(item => item.id));
            saveFavorites();
        }
    }

    function saveFavorites() {
        localStorage.setItem('webaide_favorites_v2', JSON.stringify([...favoriteResources]));
    }
    
    function toggleFavorite(resourceId, button) {
        const resourceTitle = button.dataset.title;
        if (favoriteResources.has(resourceId)) {
            favoriteResources.delete(resourceId);
            showToast(`${resourceTitle} removed from favorites.`, 'success');
        } else {
            favoriteResources.add(resourceId);
            showToast(`${resourceTitle} added to favorites.`, 'success');
        }
        const isFavorite = favoriteResources.has(resourceId);
        const { label, icon } = favoriteState(resourceTitle, isFavorite);
        button.classList.toggle('active', isFavorite);
        button.setAttribute('aria-label', label);
        button.innerHTML = icon;
        saveFavorites();
        showFavoritesState();
    }

    //================================================================
    // THEME MANAGEMENT
    //================================================================
    function showTheme() {
        const isDark = htmlEl.classList.contains('dark');
        themeToggleBtn.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme');
        themeToggleBtn.querySelectorAll('[data-theme-icon]').forEach(icon => {
            icon.classList.toggle('hidden', icon.dataset.themeIcon !== (isDark ? 'dark' : 'light'));
        });
    }

    function initializeTheme() {
        showTheme();
        themeToggleBtn.addEventListener('click', () => {
            const theme = htmlEl.classList.toggle('dark') ? 'dark' : 'light';
            localStorage.setItem('theme', theme);
            showTheme();
            announcer.textContent = `${theme === 'dark' ? 'Dark' : 'Light'} theme on.`;
        });
    }

    //================================================================
    // DATA FETCHING
    //================================================================
    async function fetchResources() {
        try {
            const [categories, resources] = await Promise.all(['categories.json', 'resources.json'].map(async file => {
                const response = await fetch(file);
                if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
                return response.json();
            }));
            const categoryNames = new Map(categories.map(category => [category.id, category.name]));
            allCategories = categories;
            allResourceData = resources.map(item => ({ ...item, Category: categoryNames.get(item.categoryId) || '' }));
        } catch (error) {
            console.error("Could not fetch resources:", error);
            resultCount.textContent = 'The resources could not be loaded. Please try again later.';
            viewToggleBtn.classList.add('hidden');
        }
        skeletonLoader.remove();
    }

    //================================================================
    // URL STATE MANAGEMENT
    //================================================================
    function updateURL() {
        const params = new URLSearchParams();
        const searchTerm = searchInput.value.trim();

        if (searchTerm) params.set('search', searchTerm);
        if (activeFilters.categories.size > 0) params.set('categories', [...activeFilters.categories].join(','));
        if (activeFilters.showFavorites) params.set('favorites', 'true');

        const queryString = params.toString();
        const hash = location.hash.startsWith('#category-') ? location.hash : '';
        history.replaceState(null, '', `${location.pathname}${queryString ? `?${queryString}` : ''}${hash}`);
    }

    // Links now use category IDs. Older links used names, and some names contain
    // commas, so match the longest run of comma-separated parts first.
    function parseCategoriesParam(value) {
        const lookup = new Map();
        allCategories.forEach(category => {
            (category.aliases || []).forEach(alias => lookup.set(alias, category.id));
        });
        allCategories.forEach(category => lookup.set(category.name, category.id));
        allCategories.forEach(category => lookup.set(category.id, category.id));

        const parts = value.split(',');
        const ids = [];
        let start = 0;
        while (start < parts.length) {
            let end = parts.length;
            while (end > start && !lookup.has(parts.slice(start, end).join(','))) end--;
            if (end > start) ids.push(lookup.get(parts.slice(start, end).join(',')));
            start = Math.max(end, start + 1);
        }
        return ids;
    }

    // Categories that have at least one resource, in display order.
    function getUsedCategories() {
        const usedIds = new Set(allResourceData.map(item => item.categoryId));
        return allCategories.filter(category => usedIds.has(category.id));
    }

    function applyStateFromURL() {
        const params = new URLSearchParams(window.location.search);
        const searchTerm = params.get('search');
        const categoriesParam = params.get('categories');
        const favoritesParam = params.get('favorites');

        if (searchTerm) {
            searchInput.value = searchTerm;
            clearSearchBtn.classList.remove('hidden');
        }
        if (favoritesParam === 'true') {
            activeFilters.showFavorites = true;
        }

        if (categoriesParam) {
            parseCategoriesParam(categoriesParam).forEach(id => activeFilters.categories.add(id));
        }
    }

    //================================================================
    // MODAL HANDLING
    //================================================================
    function setupModal() {
        allCategories.forEach(category => {
            const option = document.createElement('option');
            option.value = category.id;
            option.textContent = category.name;
            resourceCategorySelect.appendChild(option);
        });

        document.querySelectorAll('[data-open-form]').forEach(button => {
            button.addEventListener('click', () => showModal({ type: button.dataset.openForm }));
        });
        closeModalBtn.addEventListener('click', () => modal.close());
        modal.addEventListener('click', event => { if (event.target === modal) modal.close(); });

        submissionTypeRadios.forEach(radio => radio.addEventListener('change', showSubmissionFields));
        showSubmissionFields();

        const feedbackForm = document.getElementById('feedback-form');
        feedbackForm.addEventListener('submit', handleFormSubmit);
    }

    // Show the fields for the chosen type. Hidden fields are disabled, so the
    // browser neither requires nor sends them.
    function showSubmissionFields() {
        const type = document.querySelector('input[name="submission-type"]:checked')?.value;
        [[feedbackFields, 'feedback'], [resourceFields, 'resource']].forEach(([group, name]) => {
            group.classList.toggle('hidden', type !== name);
            group.querySelectorAll('input, select, textarea').forEach(field => { field.disabled = type !== name; });
        });
        showSubmissionError('');
    }

    function showSubmissionError(message, fieldId) {
        document.getElementById('submission-error').textContent = message;
        const hint = field => (field.id === 'resource-description' ? 'description-hint' : '');
        resourceFields.querySelectorAll('[aria-invalid]').forEach(field => {
            field.removeAttribute('aria-invalid');
            field.setAttribute('aria-describedby', hint(field));
        });
        const field = fieldId && resourceFields.querySelector(`#${CSS.escape(fieldId)}`);
        if (field) {
            field.setAttribute('aria-invalid', 'true');
            field.setAttribute('aria-describedby', `submission-error ${hint(field)}`.trim());
            field.focus();
        }
    }

    async function handleFormSubmit(event) {
        const form = event.target;
        const formData = new FormData(form);

        if (formData.get('submission-type') !== 'resource') {
            // "feedback" submission let it process standard Netlify post
            return;
        }

        event.preventDefault();
        const button = document.getElementById('submission-button');
        if (button.getAttribute('aria-disabled') === 'true') return;
        button.setAttribute('aria-disabled', 'true');
        button.textContent = 'Sending…';
        showSubmissionError('');

        try {
            const response = await fetch('/.netlify/functions/submit-resource', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams(formData).toString(),
            });
            const { message, field } = await response.json();
            if (response.ok) {
                form.reset();
                showSubmissionFields();
                modal.close();
                showToast(message, 'success');
            } else {
                showSubmissionError(message, field);
            }
        } catch (error) {
            console.error('Submission error:', error);
            showSubmissionError('Your resource could not be sent. Please check your connection and try again.');
        } finally {
            button.removeAttribute('aria-disabled');
            button.textContent = 'Submit';
        }
    }

    // Open the form for one purpose. People can still switch type inside it.
    function showModal({ type, resourceTitle = '' }) {
        const purposes = {
            resource: { title: 'Suggest a resource', field: 'type-resource', context: 'Resource suggestion' },
            feedback: { title: 'Send feedback', field: 'type-feedback', context: 'General feedback' },
            accessibility: { title: 'Report an accessibility problem', field: 'type-feedback', context: 'Accessibility problem on the Webaide website' },
            'report-issue': { title: `Report a problem with ${resourceTitle}`, field: 'type-feedback', context: `Issue with resource: ${resourceTitle}` },
        };
        const { title, field, context } = purposes[type];
        document.getElementById('feedback-modal-title').textContent = title;
        document.getElementById('feedback-context').value = context;
        document.getElementById(field).checked = true;
        showSubmissionFields();
        modal.showModal();
    }

    //================================================================
    // DYNAMIC CONTENT RENDERING
    //================================================================
    const categoryIcons = {
        "globe": `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 0 17.843 4.582M12 3a8.997 8.997 0 0 0-7.843 4.582m15.686 0A11.953 11.953 0 0 1 12 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0 1 21 12c0 .778-.099 1.533-.284 2.253m0 0A11.953 11.953 0 0 1 12 16.5c-2.998 0-5.74-1.1-7.843-2.918m15.686-5.418A8.959 8.959 0 0 0 21 12c0 .778-.099 1.533-.284 2.253m0 0a8.997 8.997 0 0 1-7.843 4.582M12 16.5a8.997 8.997 0 0 0-7.843-4.582m7.843 0a11.953 11.953 0 0 0 7.843-2.918m-15.686 0A11.953 11.953 0 0 0 12 10.5c2.998 0 5.74 1.1 7.843 2.918"/></svg>`,
        "monitor": `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25M19.5 5.25l-7.5 7.5-7.5-7.5m15 0a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 5.25m16.5 0V3.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v1.5"/></svg>`,
        "book": `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25"/></svg>`,
        "check-badge": `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.4-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.4-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.4 1.593-3.068a3.745 3.745 0 01 1.043-3.296 3.746 3.746 0 01 3.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.4.63 3.068 1.593a3.746 3.746 0 01 3.296 1.043 3.746 3.746 0 01 1.043 3.296A3.745 3.745 0 0121 12z"/></svg>`,
        "nodes": `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 9l10.5-3m0 0L21 9M19.5 6l-3 9.75M9 9a3 3 0 11-6 0 3 3 0 016 0zm3 9a3 3 0 11-6 0 3 3 0 016 0zm9 0a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`,
        "certificate": `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"/></svg>`,
        "list": `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75zm.007 5.25H3.75v.008h.008V12zm-.007 5.25h.007v.008H3.75v-.008z"/></svg>`,
        "people": `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"/></svg>`
    };

    const icons = {
        starOutline: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.196-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.783-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"></path></svg>`,
        starFilled: `<svg class="icon" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"></path></svg>`,
        more: `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>`,
        share: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3m0 0L8 7m4-4l4 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/></svg>`,
        x: `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"></path></svg>`,
        facebook: `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 8h-3v4h3v12h5v-12h3.642l.358-4h-4v-1.667c0-.955.192-1.333 1.115-1.333h2.885v-5h-3.808c-3.596 0-5.192 1.583-5.192 4.615v3.385z"></path></svg>`,
        linkedin: `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.98 3.5c0 1.381-1.11 2.5-2.48 2.5s-2.48-1.119-2.48-2.5c0-1.38 1.11-2.5 2.48-2.5s2.48 1.12 2.48 2.5zm.02 4.5h-5v16h5v-16zm7.982 0h-4.98v16h4.98v-8.369c0-2.029 1.56-2.029 1.56 0v8.369h4.98v-10.36c0-4.008-2.903-3.674-4.98-1.745z"></path></svg>`,
        copy: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg>`,
        report: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`,
    };

    const headingId = category => `category-${category.id}`;

    function createSections() {
        getUsedCategories().forEach(category => {
            const section = document.createElement('section');
            section.dataset.categoryId = category.id;
            section.style.setProperty('--category-color', category.color);
            section.innerHTML = `
                <h2 id="${escapeHTML(headingId(category))}" tabindex="-1">
                    <span class="category-icon">${categoryIcons[category.icon] || ''}</span>
                    <span>${escapeHTML(category.name)}</span>
                </h2>
                <ul class="card-grid" role="list"></ul>`;
            resourcesContainer.appendChild(section);
        });
    }

    // Links to each category heading, beside the resources and in the footer.
    function createCategoryLinks() {
        ['jump-list', 'footer-categories'].forEach(listId => {
            document.getElementById(listId).append(...getUsedCategories().map(category => {
                const item = document.createElement('li');
                const link = document.createElement('a');
                link.href = `#${headingId(category)}`;
                link.textContent = category.name;
                link.dataset.categoryId = category.id;
                item.append(link);
                return item;
            }));
        });
        document.addEventListener('click', event => {
            const link = event.target.closest('a[data-category-id]');
            // A filter or search may be hiding the category, so clear them first.
            if (link && resourcesContainer.querySelector(`section[data-category-id="${CSS.escape(link.dataset.categoryId)}"]`).hidden) clearFilters();
        });
    }

    function favoriteState(title, isFavorite) {
        return { label: isFavorite ? `Remove ${title} from favorites` : `Add ${title} to favorites`, icon: isFavorite ? icons.starFilled : icons.starOutline };
    }

    function createCard(item) {
        const title = escapeHTML(item['Resource Text']);
        const favorite = favoriteState(title, favoriteResources.has(item.id));
        const menuId = `menu-for-item-${escapeHTML(item.id)}`;
        const menuItem = (action, icon, text, note = '') =>
            `<button type="button" class="card-menu-item" role="menuitem" tabindex="-1" data-action="${action}">${icon}<span>${text}${note ? `<small>${note}</small>` : ''}</span></button>`;

        const card = document.createElement('li');
        card.className = 'resource-card';
        card.dataset.resourceId = item.id;
        card.innerHTML = `
            <h3><a href="${escapeHTML(safeURL(item.URL))}" target="_blank" rel="noopener noreferrer">${title}</a></h3>
            ${item.Description ? `<p>${escapeHTML(item.Description)}</p>` : ''}
            <div class="card-actions">
                <button type="button" class="btn btn-icon favorite-btn ${favoriteResources.has(item.id) ? 'active' : ''}" data-id="${escapeHTML(item.id)}" data-title="${title}" aria-label="${favorite.label}">${favorite.icon}</button>
                <button type="button" class="btn btn-icon card-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="${menuId}" aria-label="Options for ${title}">${icons.more}</button>
                <div id="${menuId}" class="card-menu hidden" role="menu" aria-label="Options for ${title}">
                    ${navigator.share ? menuItem('share-device', icons.share, 'Share…') : ''}
                    ${menuItem('share-x', icons.x, 'Share on X', 'Also copies the text')}
                    ${menuItem('share-linkedin', icons.linkedin, 'Share on LinkedIn', 'Also copies the text')}
                    ${menuItem('share-facebook', icons.facebook, 'Share on Facebook', 'Copies the text for you to paste')}
                    ${menuItem('copy', icons.copy, 'Copy text and link')}
                    ${menuItem('report-issue', icons.report, 'Report a problem')}
                </div>
            </div>`;
        return card;
    }

    function renderCards(data) {
        resourcesContainer.querySelectorAll('section').forEach(section => {
            const items = data.filter(item => item.categoryId === section.dataset.categoryId);
            section.querySelector('ul').replaceChildren(...items.map(createCard));
            // Hide the heading of any category with no matching resources
            section.hidden = items.length === 0;
        });

        const noFavorites = activeFilters.showFavorites && favoriteResources.size === 0;
        noResultsMessage.classList.toggle('hidden', data.length > 0);
        noResultsMessage.querySelector('h2').textContent = noFavorites ? 'No favorites yet' : 'No results found';
        noResultsMessage.querySelector('p').textContent = noFavorites
            ? 'Choose the star on any resource to keep it here. Favorites are saved in this browser.'
            : 'Try a different search or filter.';

        const number = `${data.length} ${data.length === 1 ? 'resource' : 'resources'}`;
        resultCount.textContent = data.length === allResourceData.length ? number
            : activeFilters.showFavorites ? `${number} in your favorites` : `${number} of ${allResourceData.length}`;
    }

    function createFilterButtons() {
        const counts = new Map();
        allResourceData.forEach(item => counts.set(item.categoryId, (counts.get(item.categoryId) || 0) + 1));
        const addButton = (id, text) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'filter-btn';
            button.dataset.category = id;
            button.textContent = text;
            filterContainer.append(button);
        };
        addButton('All', `All (${allResourceData.length})`);
        getUsedCategories().forEach(category => addButton(category.id, `${category.name} (${counts.get(category.id)})`));
    }

    function showFavoritesState() {
        favoritesToggle.setAttribute('aria-pressed', activeFilters.showFavorites);
        document.getElementById('favorites-count').textContent = favoriteResources.size || '';
    }

    function clearFilters() {
        activeFilters.categories.clear();
        activeFilters.showFavorites = false;
        searchInput.value = '';
        clearSearchBtn.classList.add('hidden');
        filterAndSearch();
    }

    function filterAndSearch() {
        const searchTerm = searchInput.value.toLowerCase().trim();
        let filteredData = allResourceData;

        // Filter by favorites
        if (activeFilters.showFavorites) {
            filteredData = filteredData.filter(item => favoriteResources.has(item.id));
        }

        // Filter by categories
        if (activeFilters.categories.size > 0) {
            filteredData = filteredData.filter(item => activeFilters.categories.has(item.categoryId));
        }

        // Filter by search term
        if (searchTerm) {
            filteredData = filteredData.filter(item => 
                item['Resource Text'].toLowerCase().includes(searchTerm) || 
                (item.Description && item.Description.toLowerCase().includes(searchTerm)) || 
                item.Category.toLowerCase().includes(searchTerm)
            );
        }
        
        renderCards(filteredData);
        updateActiveFilterButtons();
        updateURL();
    }

    //================================================================
    // EVENT LISTENERS & HANDLERS
    //================================================================
    function setupEventListeners() {
        filterContainer.addEventListener('click', handleFilterClick);
        searchInput.addEventListener('input', showSuggestions);
        searchInput.addEventListener('keydown', handleKeyboardNavigation);
        document.addEventListener('click', handleDocumentClick);
        window.addEventListener('scroll', handleScroll, { passive: true });

        backToTopButton.addEventListener('click', () => {
            document.getElementById('main-heading').focus({ preventScroll: true });
            window.scrollTo({ top: 0 });
        });

        favoritesToggle.addEventListener('click', () => {
            activeFilters.showFavorites = !activeFilters.showFavorites;
            activeFilters.categories.clear();
            searchInput.value = '';
            clearSearchBtn.classList.add('hidden');
            filterAndSearch();
            document.querySelector('.results-row').scrollIntoView();
        });

        // On small screens these open and close a panel. Focus stays on the button.
        document.querySelectorAll('.disclosure').forEach(button => {
            button.addEventListener('click', () => {
                const isOpen = button.getAttribute('aria-expanded') !== 'true';
                button.setAttribute('aria-expanded', isOpen);
                document.getElementById(button.getAttribute('aria-controls')).classList.toggle('open', isOpen);
            });
        });

        resourcesContainer.addEventListener('click', handleResourceCardClick);
        resourcesContainer.addEventListener('keydown', handleResourceCardKeydown);
        setupGlobalShare();

        // Search clear button
        searchInput.addEventListener('input', () => {
            if (searchInput.value.trim().length > 0) {
                clearSearchBtn.classList.remove('hidden');
            } else {
                clearSearchBtn.classList.add('hidden');
            }
        });

        clearSearchBtn.addEventListener('click', () => {
            searchInput.value = '';
            clearSearchBtn.classList.add('hidden');
            searchInput.focus();
            showSuggestions();
            filterAndSearch();
        });
    }

    function updateActiveFilterButtons() {
        const { categories, showFavorites } = activeFilters;
        filterContainer.querySelectorAll('.filter-btn').forEach(button => {
            const id = button.dataset.category;
            button.setAttribute('aria-pressed', id === 'All' ? !showFavorites && categories.size === 0 : categories.has(id));
        });
        document.getElementById('filter-count').textContent = categories.size ? ` (${categories.size} chosen)` : '';
        showFavoritesState();
    }

    function handleFilterClick(e) {
        const targetButton = e.target.closest('.filter-btn');
        if (!targetButton) return;

        const category = targetButton.dataset.category;
        
        if (category === 'All') {
            activeFilters.categories.clear();
            activeFilters.showFavorites = false;
        } else {
            activeFilters.showFavorites = false;
            if (activeFilters.categories.has(category)) {
                activeFilters.categories.delete(category);
            } else {
                activeFilters.categories.add(category);
            }
        }
        filterAndSearch();
    }

    function showSuggestions() {
        const query = searchInput.value.toLowerCase().trim();
        suggestionsList.innerHTML = '';
        searchInput.removeAttribute('aria-activedescendant');
        if (query.length < 2) {
            suggestionsList.classList.add('hidden');
            searchInput.setAttribute('aria-expanded', 'false');
            return;
        }

        const filteredSuggestions = allResourceData
            .filter(item => item['Resource Text'].toLowerCase().includes(query))
            .slice(0, 5);
            
        if (filteredSuggestions.length > 0) {
            filteredSuggestions.forEach((item, index) => {
                const li = document.createElement('li');
                li.textContent = item['Resource Text'];
                li.className = 'suggestion-item';
                li.setAttribute('role', 'option');
                li.setAttribute('aria-selected', 'false');
                li.id = `suggestion-${index}`;
                li.addEventListener('click', () => {
                    searchInput.value = item['Resource Text'];
                    clearSearchBtn.classList.remove('hidden');
                    suggestionsList.classList.add('hidden');
                    searchInput.setAttribute('aria-expanded', 'false');
                    filterAndSearch();
                });
                suggestionsList.appendChild(li);
            });
            suggestionsList.classList.remove('hidden');
            searchInput.setAttribute('aria-expanded', 'true');
        } else {
            suggestionsList.classList.add('hidden');
            searchInput.setAttribute('aria-expanded', 'false');
        }
        activeSuggestionIndex = -1;
    }

    function handleKeyboardNavigation(e) {
        const items = suggestionsList.querySelectorAll('.suggestion-item');
        if (suggestionsList.classList.contains('hidden') && e.key !== 'Enter') return;

        if (e.key === 'Enter') {
            e.preventDefault();
            if (activeSuggestionIndex > -1 && items[activeSuggestionIndex]) {
                items[activeSuggestionIndex].click();
            } else {
                filterAndSearch();
            }
            suggestionsList.classList.add('hidden');
            searchInput.setAttribute('aria-expanded', 'false');
            return;
        }

        if (items.length === 0) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            activeSuggestionIndex = (activeSuggestionIndex + 1) % items.length;
            updateSuggestionHighlight(items);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            activeSuggestionIndex = (activeSuggestionIndex - 1 + items.length) % items.length;
            updateSuggestionHighlight(items);
        } else if (e.key === 'Escape') {
            suggestionsList.classList.add('hidden');
            searchInput.setAttribute('aria-expanded', 'false');
        }
    }

    function updateSuggestionHighlight(items) {
        items.forEach((item, index) => {
            item.classList.remove('active');
            item.setAttribute('aria-selected', index === activeSuggestionIndex);
        });
        const currentActiveItem = items[activeSuggestionIndex];
        if (currentActiveItem) { 
            currentActiveItem.classList.add('active'); 
            searchInput.setAttribute('aria-activedescendant', currentActiveItem.id); 
            currentActiveItem.scrollIntoView({ block: 'nearest' }); 
        }
    }

    function handleScroll() {
        backToTopButton.classList.toggle('visible', window.scrollY > 600);
    }

    function handleDocumentClick(e) {
        if (!e.target.closest('#search-container')) {
            suggestionsList.classList.add('hidden');
            searchInput.setAttribute('aria-expanded', 'false');
        }
        if (!e.target.closest('.card-actions')) {
             document.querySelectorAll('.card-menu').forEach(menu => {
                const button = menu.previousElementSibling;
                if(button && button.getAttribute('aria-expanded') === 'true') {
                    closeMenu(menu, button);
                }
            });
        }
    }

    const isPhone = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);

    function copyText(text, success) {
        // Started before any new tab opens, because browsers only allow copying from the page in use.
        const copying = navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error('Copying is not available'));
        copying.then(
            () => showToast(success),
            () => showToast('The text could not be copied. Please copy it from the page instead.', 'error')
        );
    }

    const openShare = address => window.open(address, '_blank', 'noopener');

    function setupGlobalShare() {
        const text = `Webaide: web accessibility standards, guides, checklists and testing tools, all in one place.\n\n${SITE}`;
        document.getElementById('share-twitter').href = shareOnX(text);
        document.getElementById('share-facebook').href = shareOnFacebook(SITE);
        document.getElementById('share-linkedin').href = shareOnLinkedIn(text, SITE, isPhone);
        document.getElementById('copy-link-btn').addEventListener('click', () => copyText(SITE, 'Webaide link copied.'));
    }

    // Card Actions Click Handler
    function handleResourceCardClick(e) {
        const favoriteButton = e.target.closest('.favorite-btn');
        if (favoriteButton) {
            toggleFavorite(favoriteButton.dataset.id, favoriteButton);
            return;
        }
        
        const menuButton = e.target.closest('.card-menu-btn');
        if (menuButton) {
            toggleMenu(menuButton);
            return;
        }
        
        const menuItem = e.target.closest('.card-menu-item');
        if(menuItem) {
            handleMenuAction(menuItem);
            return;
        }
    }
    
    function handleResourceCardKeydown(e) {
        if (e.key === 'Tab') {
            const openMenu = document.querySelector('.card-menu:not(.hidden)');
            if (openMenu) closeMenu(openMenu, openMenu.previousElementSibling);
        }

        if (e.key === 'Escape') { 
            const openMenu = document.querySelector('.card-menu:not(.hidden)'); 
            if (openMenu) { 
                const button = openMenu.previousElementSibling; 
                closeMenu(openMenu, button); 
                button.focus(); 
            }
        }
        
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const activeItem = document.activeElement.closest('.card-menu-item');
            if(activeItem) {
                 e.preventDefault();
                 const items = Array.from(activeItem.parentElement.children).filter(el => el.matches('.card-menu-item'));
                 const currentIndex = items.indexOf(activeItem);
                 const nextIndex = e.key === 'ArrowDown' ? (currentIndex + 1) % items.length : (currentIndex - 1 + items.length) % items.length;
                 items[nextIndex].focus();
            }
        }
    }
    
    function toggleMenu(button) {
        const menu = button.nextElementSibling;
        const isExpanded = button.getAttribute('aria-expanded') === 'true';
        // Close all other active menus
        document.querySelectorAll('.card-menu').forEach(m => {
            if (m !== menu) {
                const b = m.previousElementSibling;
                if(b) closeMenu(m,b);
            }
        });
        if (isExpanded) closeMenu(menu, button); else openMenu(menu, button);
    }

    function openMenu(menu, button) {
        menu.classList.remove('hidden');
        button.setAttribute('aria-expanded', 'true');
        const firstItem = menu.querySelector('.card-menu-item');
        if(firstItem) firstItem.focus();
    }

    function closeMenu(menu, button) {
        menu.classList.add('hidden');
        button.setAttribute('aria-expanded', 'false');
    }

    function handleMenuAction(menuItem) {
        const card = menuItem.closest('.resource-card');
        const button = card.querySelector('.card-menu-btn');
        const menu = menuItem.closest('.card-menu');

        const data = allResourceData.find(d => d.id === card.dataset.resourceId);
        if (!data) return;

        const action = menuItem.dataset.action;
        
        closeMenu(menu, button);
        button.focus();

        const title = data['Resource Text'];
        const text = postText(data);
        if (action === 'report-issue') {
            showModal({ type: 'report-issue', resourceTitle: title });
        } else if (action === 'share-device') {
            // Rejected when the person closes the share menu, which needs no message.
            navigator.share({ title, text }).catch(error => {
                if (error.name !== 'AbortError') showToast('Sharing did not work. Try copying the text instead.', 'error');
            });
        } else if (action === 'share-x') {
            const post = postTextForX(data);
            copyText(post, 'Post text copied. If your X post is empty, paste it in.');
            openShare(shareOnX(post));
        } else if (action === 'share-linkedin') {
            copyText(text, 'Post text copied. If your LinkedIn post is empty, paste it in.');
            openShare(shareOnLinkedIn(text, data.URL, isPhone));
        } else if (action === 'share-facebook') {
            copyText(text, 'Post text copied. Paste it into your Facebook post.');
            openShare(shareOnFacebook(data.URL));
        } else if (action === 'copy') {
            copyText(text, `Copied the text and link for ${title}.`);
        }
    }

    //================================================================
    // INITIALIZATION
    //================================================================
    async function init() {
        initializeTheme();
        initializeViewMode();
        await fetchResources();
        if (allResourceData.length > 0) {
            loadFavorites();
            createSections();
            createCategoryLinks();
            createFilterButtons();
            applyStateFromURL();
            filterAndSearch();
            setupModal();
            // The category headings did not exist when the page opened, so go to one now.
            const target = location.hash.startsWith('#category-') && document.getElementById(location.hash.slice(1));
            if (target) {
                target.scrollIntoView();
                target.focus({ preventScroll: true });
            }
        }
        setupEventListeners();
    }

    init();
});