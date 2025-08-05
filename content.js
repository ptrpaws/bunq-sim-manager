console.log("bunq SIM Manager Extension Loaded!");

let isPanelDataLoaded = false;

function getBunqCredentials() {
    try {
        const userIdMatch = window.location.pathname.match(/\/user\/(\d+)/);
        const sessionBrowserData = sessionStorage.getItem('bunq:sessionBrowser');
        if (!userIdMatch || !sessionBrowserData) return null;

        const userId = userIdMatch[1];
        const session = JSON.parse(sessionBrowserData);
        const clientProof = session.client_proof;
        if (!userId || !clientProof) return null;

        return { userId, clientProof };
    } catch (error) {
        console.error("bunq-sim-manager: failed to get credentials:", error);
        return null;
    }
}

function getBunqClientVersion() {
    try {
        const deviceData = localStorage.getItem("bunq:deviceBrowser");
        if (deviceData) {
            const version = JSON.parse(deviceData).version;
            if (version) return version;
        }
    } catch (error) {
        console.warn("bunq-sim-manager: could not read dynamic client version", error);
    }
    // fallback if localStorage fails
    console.warn("bunq-sim-manager: using hardcoded client version");
    return 'BUNQ_WEB:PRODUCTION:202508041639';
}

function setupExtensionUI(targetContainer) {
    if (document.getElementById('show-sim-panel-btn')) return;

    console.log("bunq-sim-manager: injecting UI trigger...");

    const toggleButton = document.createElement('button');
    toggleButton.id = 'show-sim-panel-btn';
    toggleButton.textContent = '📱 Show eSIM Management';
    toggleButton.addEventListener('click', handleTogglePanelClick);

    const panel = document.createElement('div');
    panel.id = 'bunq-sim-manager-panel';
    panel.style.display = 'none';
    panel.innerHTML = `<div class="loading-placeholder">Loading SIM data...</div>`;

    targetContainer.prepend(panel);
    targetContainer.prepend(toggleButton);
}

function handleTogglePanelClick(event) {
    const button = event.target;
    const panel = document.getElementById('bunq-sim-manager-panel');
    const isHidden = panel.style.display === 'none';

    if (isHidden) {
        panel.style.display = 'block';
        button.textContent = ' Hide eSIM Management';
        if (!isPanelDataLoaded) {
            fetchAndDisplayInitialData();
            isPanelDataLoaded = true;
        }
    } else {
        panel.style.display = 'none';
        button.textContent = '📱 Show eSIM Management';
    }
}

async function fetchAndDisplayInitialData() {
    const credentials = getBunqCredentials();
    if (!credentials) return;

    const panel = document.getElementById('bunq-sim-manager-panel');
    panel.innerHTML = `<div class="loading-placeholder">Fetching your SIM details...</div>`;

    try {
        const simData = await bunqFetch(`user/${credentials.userId}/sim-virtual`);
        const sims = simData.Response.map(item => item.SimVirtual);

        panel.innerHTML = `
            <h3>📱 eSIM Management</h3>
            <div id="sim-selector-container"></div>
            <div id="sim-info-container"></div>
            <div id="sim-management-content" style="display: none;">
                <hr>
                <h4>🛒 Available Packages</h4>
                <div id="country-selector-container"></div>
                <div id="sim-packages-container"></div>
                <hr>
                <h4>📜 Purchase History</h4>
                <div id="sim-history-container"></div>
            </div>
        `;

        if (sims.length === 0) {
            displayNoSimsUI(credentials.userId);
        } else {
            document.getElementById('sim-management-content').style.display = 'block';
            populateSimSelector(sims, credentials.userId);
            displayDataForSim(sims[0], credentials.userId);
        }
    } catch (error) {
        panel.innerHTML = `<div class="sim-details">Error loading SIM data: ${error.message}</div>`;
    }
}

async function bunqFetch(path, options = {}) {
    const credentials = getBunqCredentials();
    if (!credentials) throw new Error("Credentials not available.");

    const headers = {
        'accept': 'application/json',
        'x-bunq-authentication-client-proof': credentials.clientProof,
        'x-bunq-authentication-token-type': 'USER',
        'x-bunq-client-request-id': crypto.randomUUID(),
        'x-bunq-language': 'en_US',
        'origin': 'https://web.bunq.com',
        'x-bunq-client-version': getBunqClientVersion(),
        ...options.headers,
    };

    if (options.body) headers['content-type'] = 'application/json';

    const response = await fetch(`https://api.web.bunq.com/v1/${path}`, { ...options, headers, credentials: 'include' });

    if (!response.ok) {
        const errorData = await response.json();
        console.error("bunq API Error:", errorData);
        throw new Error(errorData.Error[0].error_description);
    }
    return response.json();
}

function getFlagEmoji(countryCode) {
    if (!countryCode || countryCode.length !== 2) return '🏳️';
    const codePoints = countryCode.toUpperCase().split('').map(char => 127397 + char.charCodeAt());
    return String.fromCodePoint(...codePoints);
}

function formatBunqDate(dateString) {
    if (!dateString) return 'N/A';
    const options = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' };
    return new Date(dateString).toLocaleString('en-GB', options).replace(',', '');
}

function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `bunq-toast toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 100);
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 500);
    }, 4000);
}

function customConfirm(message) {
    return new Promise(resolve => {
        const existingModal = document.getElementById('bunq-confirm-modal');
        if (existingModal) existingModal.remove();

        const modal = document.createElement('div');
        modal.id = 'bunq-confirm-modal';
        modal.innerHTML = `
            <div id="bunq-confirm-content">
                <h3>Confirm Action</h3>
                <p id="bunq-confirm-message">${message}</p>
                <div id="bunq-confirm-actions">
                    <button id="bunq-confirm-cancel" class="bunq-confirm-btn">Cancel</button>
                    <button id="bunq-confirm-ok" class="bunq-confirm-btn primary">Confirm</button>
                </div>
            </div>`;
        document.body.appendChild(modal);

        const cleanupAndResolve = (value) => {
            modal.remove();
            resolve(value);
        };

        modal.querySelector('#bunq-confirm-ok').addEventListener('click', () => cleanupAndResolve(true));
        modal.querySelector('#bunq-confirm-cancel').addEventListener('click', () => cleanupAndResolve(false));
        modal.addEventListener('click', (e) => {
            if (e.target.id === 'bunq-confirm-modal') cleanupAndResolve(false);
        });
    });
}

async function handleAsyncButtonAction(button, loadingText, actionCallback) {
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = loadingText;
    try {
        await actionCallback();
    } catch (error) {
        showToast(`Failed: ${error.message}`, 'error');
        button.disabled = false;
        button.textContent = originalText;
    }
}

function displayNoSimsUI(userId) {
    document.getElementById('sim-info-container').innerHTML = `<div class="sim-details">No eSIM found on this account.</div>`;
    document.getElementById('sim-management-content').style.display = 'none';
    const selectorContainer = document.getElementById('sim-selector-container');
    selectorContainer.innerHTML = `<button id="add-sim-btn" data-user-id="${userId}">Activate your first eSIM</button>`;
    selectorContainer.querySelector('#add-sim-btn').addEventListener('click', handleAddSimClick);
}

function populateSimSelector(sims, userId) {
    const selectorContainer = document.getElementById('sim-selector-container');
    if (sims.length <= 1) {
        selectorContainer.innerHTML = '';
        return;
    }

    let selectHTML = `<select id="sim-selector" class="country-selector" data-user-id="${userId}">`;
    sims.forEach(sim => {
        selectHTML += `<option value="${sim.id}">SIM ID: ${sim.id} (${sim.status})</option>`;
    });
    selectHTML += `</select>`;
    selectorContainer.innerHTML = selectHTML;
    selectorContainer.querySelector('#sim-selector').addEventListener('change', handleSimChange);
}

async function displayDataForSim(sim, userId) {
    displaySimInfo(sim);
    await Promise.all([
        fetchAndPopulateCountrySelector(sim.id, userId),
        fetchAndDisplayAvailablePackages(sim.id, userId, "GLOBAL"),
        fetchAndDisplayHistory(sim.id, userId)
    ]);
}

function displaySimInfo(sim) {
    const installUrl = sim.url_installation;
    const container = document.getElementById('sim-info-container');
    container.innerHTML = `
        <div class="sim-details">
            <div><strong>SIM ID:</strong> ${sim.id} <span class="status">${sim.status}</span></div>
            ${installUrl ? `<button id="show-qr-btn" data-url="${installUrl}">Show Install QR</button>` : ''}
        </div>`;
    if (installUrl) {
        container.querySelector('#show-qr-btn').addEventListener('click', handleShowQrClick);
    }
}

async function fetchAndPopulateCountrySelector(simId, userId) {
    const container = document.getElementById('country-selector-container');
    container.innerHTML = `<select class="country-selector" disabled><option>Loading countries...</option></select>`;
    try {
        const data = await bunqFetch(`user/${userId}/sim-virtual/${simId}/product-offering-country`);
        const countries = data.Response.map(c => c.OneGlobalSimVirtualProductOfferingCountry.country).sort();
        let selectHTML = `<select id="country-selector" class="country-selector" data-sim-id="${simId}" data-user-id="${userId}"><option value="GLOBAL">🌐 Global Packages</option>`;
        countries.forEach(countryCode => {
            selectHTML += `<option value="${countryCode}">${getFlagEmoji(countryCode)} ${countryCode}</option>`;
        });
        selectHTML += `</select>`;
        container.innerHTML = selectHTML;
        document.getElementById('country-selector').addEventListener('change', handleCountryChange);
    } catch (error) {
        container.innerHTML = "<div class='error-text'>Could not load country list.</div>";
        console.error("Error fetching country list:", error);
    }
}

async function fetchAndDisplayAvailablePackages(simId, userId, countryCode) {
    const container = document.getElementById('sim-packages-container');
    const flag = getFlagEmoji(countryCode);
    container.innerHTML = `<div class="package-item">Loading packages for ${countryCode === 'GLOBAL' ? '🌐 Global' : flag + ' ' + countryCode}...</div>`;
    try {
        const path = `user/${userId}/sim-virtual/${simId}/product-offering?count=20&${
            (countryCode === "GLOBAL") ? 'coverage_type=GLOBAL' : `coverage_type=COUNTRY_SPECIFIC&coverage_country=${countryCode}`
        }`;
        const data = await bunqFetch(path);

        container.innerHTML = "";
        if (data.Response.length === 0) {
            container.innerHTML = "<div class='package-item'>No packages available for this selection.</div>";
            return;
        }

        const fragment = document.createDocumentFragment();
        data.Response.forEach(pkgWrapper => {
            const pkg = pkgWrapper.SimVirtualProductOffering;
            const itemDiv = document.createElement('div');
            itemDiv.className = 'package-item';
            itemDiv.innerHTML = `<span>${pkg.name} - <strong>€${pkg.price.value}</strong></span>`;

            const button = document.createElement('button');
            button.textContent = 'Purchase';
            button.dataset.productId = pkg.product_offering_id;
            button.dataset.simId = simId;
            button.dataset.userId = userId;
            button.addEventListener('click', handlePurchaseClick);

            itemDiv.appendChild(button);
            fragment.appendChild(itemDiv);
        });
        container.appendChild(fragment);

    } catch (error) {
        container.innerHTML = `<div class="package-item error-text">Error fetching packages: ${error.message}</div>`;
    }
}

async function fetchAndDisplayHistory(simId, userId) {
    const container = document.getElementById('sim-history-container');
    container.innerHTML = `<div class="history-item">Loading purchase history...</div>`;
    try {
        const data = await bunqFetch(`user/${userId}/sim-virtual/${simId}/product-order?count=10`);
        container.innerHTML = "";

        if (data.Response.length === 0) {
            container.innerHTML = "<div class='history-item'>No purchase history found.</div>";
            return;
        }

        const fragment = document.createDocumentFragment();
        data.Response.forEach(orderWrapper => {
            const order = orderWrapper.SimVirtualProductOrder;
            const balance = order.allowance_balance;
            const percentage = balance.value_initial > 0 ? (balance.value_remaining / balance.value_initial) * 100 : 0;
            const eliteBenefitHTML = order.is_bunq_elite_benefit ? `<div class="elite-benefit-badge">💎 bunq Elite benefit</div>` : '';

            const itemDiv = document.createElement('div');
            itemDiv.className = 'history-item';
            itemDiv.innerHTML = `
                <div class="history-item-header">
                    <strong>${order.product_offering_name}</strong>
                    <span class="status">${order.status}</span>
                </div>
                ${eliteBenefitHTML}
                <div class="balance-info">
                    <span>Balance: ${balance.value_remaining} / ${balance.value_initial} MB</span>
                </div>
                <div class="progress-bar"><div class="progress-bar-inner" style="width: ${percentage}%;"></div></div>
                <div class="date-info">Purchased: ${formatBunqDate(order.created)} | Expires: ${formatBunqDate(order.expiry_time)}</div>
            `;
            fragment.appendChild(itemDiv);
        });
        container.appendChild(fragment);

    } catch (error) {
        container.innerHTML = `<div class="history-item error-text">Error fetching history: ${error.message}</div>`;
    }
}

async function handleAddSimClick(event) {
    const button = event.target;
    const { userId } = button.dataset;
    const confirmed = await customConfirm("This will create a new eSIM on your account. Are you sure?");
    if (!confirmed) return;

    await handleAsyncButtonAction(button, "Activating...", async () => {
        await bunqFetch(`user/${userId}/sim-virtual`, { method: 'POST', body: '{}' });
        showToast('eSIM created successfully! Reloading...', 'success');
        setTimeout(() => window.location.reload(), 2000);
    });
}

async function handleSimChange(event) {
    const selectedSimId = event.target.value;
    const { userId } = event.target.dataset;
    const simData = await bunqFetch(`user/${userId}/sim-virtual`);
    const sims = simData.Response.map(item => item.SimVirtual);
    const selectedSim = sims.find(sim => sim.id.toString() === selectedSimId);
    if (selectedSim) {
        displayDataForSim(selectedSim, userId);
    }
}

async function handlePurchaseClick(e) {
    const button = e.target;
    const { productId, simId, userId } = button.dataset;
    const confirmed = await customConfirm(`Are you sure you want to purchase this data package?`);
    if (!confirmed) return;

    await handleAsyncButtonAction(button, "Purchasing...", async () => {
        await bunqFetch(`user/${userId}/sim-virtual/${simId}/product-order`, {
            method: 'POST',
            body: JSON.stringify({ product_offering_id: productId, country_purchase: "NL", type: "TOP_UP", activation_type: "IMMEDIATE" })
        });
        showToast('Purchase successful! Refreshing...', 'success');
        setTimeout(fetchAndDisplayInitialData, 2000);
    });
}

function handleShowQrClick(event) {
    const fullInstallUrl = event.target.dataset.url;
    let qrData = fullInstallUrl;
    try {
        const urlObject = new URL(fullInstallUrl);
        const cardData = urlObject.searchParams.get('carddata');
        if (cardData?.startsWith('LPA:')) {
            qrData = cardData;
        } else {
          console.warn("Could not parse LPA data, using full URL as fallback.");
        }
    } catch (e) {
        console.warn("Could not parse URL, using full URL as fallback.", e);
    }

    const existingModal = document.getElementById('qr-modal');
    if (existingModal) existingModal.remove();

    const modal = document.createElement('div');
    modal.id = 'qr-modal';
    modal.innerHTML = `
        <div id="qr-modal-content">
            <h3>eSIM Installation Code</h3>
            <div id="qrcode"></div>
            <p>${qrData}</p>
        </div>`;
    document.body.appendChild(modal);

    new QRCode(document.getElementById("qrcode"), { text: qrData, width: 256, height: 256, correctLevel: QRCode.CorrectLevel.H });
    modal.addEventListener('click', (e) => {
        if (e.target.id === 'qr-modal') modal.remove();
    });
}

function handleCountryChange(event) {
    const selectedCountry = event.target.value;
    const { simId, userId } = event.target.dataset;
    fetchAndDisplayAvailablePackages(simId, userId, selectedCountry);
}

const observer = new MutationObserver(() => {
    if (window.location.pathname.startsWith('/user/')) {
        const targetContainer = document.querySelector('main');
        if (targetContainer) {
            setupExtensionUI(targetContainer);
        }
    }
});

observer.observe(document.body, { childList: true, subtree: true });
