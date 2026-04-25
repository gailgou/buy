let currentUser = null;
let currentProduct = null;
let pendingOrder = null;
let cartData = { inStock: [], outOfStock: [], total: 0 };
let selectedInStockItems = new Set();
let selectedOutOfStockItems = new Set();
let pendingCartCheckout = { itemIds: [], totalPrice: 0, details: [] };
let currentCartTab = 'inStock';
let currentSpecs = { categories: [], skus: [] };
let selectedSpecs = {};
let currentSku = null;

document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    loadProducts();
    loadCart();
    setupEventListeners();
});

function setupEventListeners() {
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('recharge-form').addEventListener('submit', handleRecharge);
    document.getElementById('add-product-form').addEventListener('submit', handleAddProduct);
}

async function checkAuth() {
    try {
        const response = await fetch('/api/user');
        if (response.ok) {
            const user = await response.json();
            setLoggedInUser(user);
        } else {
            setGuestMode();
        }
    } catch (error) {
        setGuestMode();
    }
}

function setGuestMode() {
    currentUser = null;
    document.getElementById('user-menu').style.display = 'flex';
    document.getElementById('logged-in-menu').style.display = 'none';
    document.getElementById('guest-notice').style.display = 'block';
}

function setLoggedInUser(user) {
    currentUser = user;
    document.getElementById('user-menu').style.display = 'none';
    document.getElementById('logged-in-menu').style.display = 'flex';
    document.getElementById('guest-notice').style.display = 'none';
    document.getElementById('username-display').textContent = user.username;
    document.getElementById('balance-display').textContent = user.balance.toFixed(2);
    
    if (user.is_admin) {
        document.getElementById('admin-btn').style.display = 'inline-block';
    } else {
        document.getElementById('admin-btn').style.display = 'none';
    }
}

function showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
    document.getElementById(`${page}-page`).style.display = 'block';
    
    if (page === 'shop') {
        loadProducts();
    } else if (page === 'orders') {
        loadOrders();
    } else if (page === 'admin') {
        loadAdminProducts();
    }
}

function showModal(modal) {
    document.getElementById(`${modal}-modal`).style.display = 'flex';
}

function hideModal(modal) {
    document.getElementById(`${modal}-modal`).style.display = 'none';
    clearErrors();
}

function clearErrors() {
    document.querySelectorAll('.error-msg').forEach(el => {
        el.style.display = 'none';
        el.textContent = '';
    });
}

function showError(elementId, message) {
    const el = document.getElementById(elementId);
    el.textContent = message;
    el.style.display = 'block';
}

function showToast(message, options = {}) {
    const toast = document.getElementById('toast');
    
    if (options.action && options.actionText) {
        toast.innerHTML = `
            <span>${message}</span>
            <span class="toast-action" onclick="${options.action}">${options.actionText}</span>
        `;
    } else {
        toast.textContent = message;
    }
    
    toast.style.display = 'block';
    
    if (toast.timeoutId) {
        clearTimeout(toast.timeoutId);
    }
    
    toast.timeoutId = setTimeout(() => {
        toast.style.display = 'none';
        toast.innerHTML = '';
    }, 3000);
}

function previewImage(input) {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function(e) {
            document.getElementById('preview-img').src = e.target.result;
            document.getElementById('image-preview').style.display = 'block';
            document.getElementById('product-image-url').value = '';
        };
        reader.readAsDataURL(input.files[0]);
    }
}

function clearPreview() {
    document.getElementById('product-image-file').value = '';
    document.getElementById('preview-img').src = '';
    document.getElementById('image-preview').style.display = 'none';
}

async function handleLogin(e) {
    e.preventDefault();
    const username = document.getElementById('login-username').value;
    const password = document.getElementById('login-password').value;
    
    try {
        const response = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('login');
            setLoggedInUser(data.user);
            await mergeCartAfterLogin();
            showToast('登录成功！');
        } else {
            showError('login-error', data.error);
        }
    } catch (error) {
        showError('login-error', '登录失败，请重试');
    }
}

async function handleRegister(e) {
    e.preventDefault();
    const username = document.getElementById('register-username').value;
    const password = document.getElementById('register-password').value;
    const confirm = document.getElementById('register-confirm').value;
    
    if (password !== confirm) {
        showError('register-error', '两次输入的密码不一致');
        return;
    }
    
    try {
        const response = await fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('register');
            showToast('注册成功！请登录');
            showModal('login');
        } else {
            showError('register-error', data.error);
        }
    } catch (error) {
        showError('register-error', '注册失败，请重试');
    }
}

async function logout() {
    try {
        await fetch('/api/logout', { method: 'POST' });
    } catch (error) {
        console.error('Logout error:', error);
    }
    setGuestMode();
    showPage('shop');
    showToast('已退出登录');
}

async function handleRecharge(e) {
    e.preventDefault();
    const amount = parseFloat(document.getElementById('recharge-amount').value);
    
    if (!amount || amount <= 0) {
        showError('recharge-error', '请输入有效的充值金额');
        return;
    }
    
    try {
        const response = await fetch('/api/recharge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('recharge');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            showToast(`充值成功！已充值 ¥${amount.toFixed(2)}`);
        } else {
            showError('recharge-error', data.error);
        }
    } catch (error) {
        showError('recharge-error', '充值失败，请重试');
    }
}

function setRechargeAmount(amount) {
    document.getElementById('recharge-amount').value = amount;
}

async function loadProducts() {
    try {
        const response = await fetch('/api/products');
        const products = await response.json();
        renderProducts(products, 'products-grid', false);
    } catch (error) {
        console.error('Load products error:', error);
    }
}

async function loadAdminProducts() {
    try {
        const response = await fetch('/api/products');
        const products = await response.json();
        renderProducts(products, 'admin-products-grid', true);
    } catch (error) {
        console.error('Load admin products error:', error);
    }
}

function renderProducts(products, containerId, isAdmin) {
    const container = document.getElementById(containerId);
    
    if (products.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📦</div>
                <p>暂无商品</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = products.map(product => `
        <div class="product-card" onclick="${isAdmin ? '' : `viewProduct(${product.id})`}">
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22200%22/><text x=%22100%22 y=%22110%22 text-anchor=%22middle%22 fill=%22%23999%22>暂无图片</text></svg>'}" 
                 alt="${product.name}" class="product-image">
            <div class="product-content">
                <h4 class="product-name">${product.name}</h4>
                <p class="product-price">¥${product.price.toFixed(2)}</p>
                <p class="product-stock ${product.stock <= 10 ? 'low' : ''}">
                    库存: ${product.stock} 件${product.stock <= 10 ? ' (库存紧张)' : ''}
                </p>
                ${isAdmin ? `
                    <div class="admin-card-actions">
                        <button class="btn btn-info" onclick="event.stopPropagation(); openSpecManage(${product.id}, '${product.name}')">规格</button>
                        <button class="btn btn-secondary" onclick="event.stopPropagation(); editProduct(${product.id})">编辑</button>
                        <button class="btn btn-danger" onclick="event.stopPropagation(); deleteProduct(${product.id})">删除</button>
                    </div>
                ` : `
                    <button class="btn btn-primary btn-block" onclick="event.stopPropagation(); viewProduct(${product.id})">查看详情</button>
                `}
            </div>
        </div>
    `).join('');
}

async function viewProduct(productId) {
    try {
        const [productResponse, specsResponse] = await Promise.all([
            fetch(`/api/products/${productId}`),
            fetch(`/api/products/${productId}/specs`)
        ]);
        
        const product = await productResponse.json();
        currentProduct = product;
        
        if (specsResponse.ok) {
            currentSpecs = await specsResponse.json();
        } else {
            currentSpecs = { categories: [], skus: [] };
        }
        
        selectedSpecs = {};
        currentSku = null;
        
        document.getElementById('detail-image').src = product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 300 300%22><rect fill=%22%23f0f0f0%22 width=%22300%22 height=%22300%22/><text x=%22150%22 y=%22160%22 text-anchor=%22middle%22 fill=%22%23999%22 font-size=%2220%22>暂无图片</text></svg>';
        document.getElementById('detail-name').textContent = product.name;
        document.getElementById('detail-price').textContent = product.price.toFixed(2);
        document.getElementById('detail-stock').textContent = product.stock;
        document.getElementById('detail-description').textContent = product.description || '暂无描述';
        
        const originalPriceEl = document.getElementById('detail-original-price');
        originalPriceEl.style.display = 'none';
        
        document.getElementById('purchase-quantity').value = 1;
        document.getElementById('purchase-quantity').max = product.stock;
        
        const specSelection = document.getElementById('spec-selection');
        const specError = document.getElementById('spec-error');
        specError.style.display = 'none';
        
        if (currentSpecs.categories && currentSpecs.categories.length > 0) {
            renderSpecSelection();
            specSelection.style.display = 'block';
        } else {
            specSelection.style.display = 'none';
        }
        
        updateTotalPrice();
        
        const purchaseSection = document.getElementById('purchase-section');
        const loginHint = document.getElementById('login-hint');
        
        if (currentUser) {
            purchaseSection.style.display = 'block';
            loginHint.style.display = 'none';
        } else {
            purchaseSection.style.display = 'block';
            loginHint.style.display = 'block';
        }
        
        showModal('product');
    } catch (error) {
        console.error('View product error:', error);
        showToast('加载商品详情失败');
    }
}

function renderSpecSelection() {
    const specSelection = document.getElementById('spec-selection');
    const categories = currentSpecs.categories || [];
    
    if (categories.length === 0) {
        specSelection.style.display = 'none';
        return;
    }
    
    specSelection.innerHTML = categories.map(category => `
        <div class="spec-category" data-category-id="${category.id}">
            <div class="spec-category-name">${category.name}</div>
            <div class="spec-options">
                ${category.options.map(option => {
                    const isDisabled = isOptionDisabled(category.id, option.id);
                    const isSelected = selectedSpecs[category.id] === option.id;
                    
                    let optionClass = 'spec-option';
                    if (isDisabled) optionClass += ' disabled';
                    if (isSelected) optionClass += ' selected';
                    
                    if (option.image) {
                        return `
                            <div class="${optionClass}" 
                                 data-category-id="${category.id}" 
                                 data-option-id="${option.id}"
                                 data-option-name="${option.name}"
                                 onclick="selectSpec(${category.id}, ${option.id}, '${option.name.replace(/'/g, "\\'")}')">
                                <img src="${option.image}" alt="${option.name}" class="spec-option-image">
                                <span class="spec-option-label">${option.name}</span>
                            </div>
                        `;
                    } else {
                        return `
                            <div class="${optionClass}" 
                                 data-category-id="${category.id}" 
                                 data-option-id="${option.id}"
                                 data-option-name="${option.name}"
                                 onclick="selectSpec(${category.id}, ${option.id}, '${option.name.replace(/'/g, "\\'")}')">
                                ${option.name}
                            </div>
                        `;
                    }
                }).join('')}
            </div>
        </div>
    `).join('');
}

function isOptionDisabled(categoryId, optionId) {
    if (!currentSpecs.skus || currentSpecs.skus.length === 0) {
        return false;
    }
    
    const otherSelections = { ...selectedSpecs };
    otherSelections[categoryId] = optionId;
    
    const categories = currentSpecs.categories || [];
    const selectedCount = Object.keys(otherSelections).length;
    
    if (selectedCount < categories.length) {
        return false;
    }
    
    const matchedSku = currentSpecs.skus.find(sku => {
        if (!sku.spec_values || sku.spec_values.length === 0) return false;
        return categories.every(cat => {
            const specValue = sku.spec_values.find(v => v.category_id === cat.id);
            return specValue && otherSelections[cat.id] === specValue.option_id;
        });
    });
    
    return !matchedSku || matchedSku.stock <= 0;
}

function selectSpec(categoryId, optionId, optionName) {
    const optionEl = document.querySelector(`.spec-option[data-category-id="${categoryId}"][data-option-id="${optionId}"]`);
    if (optionEl && optionEl.classList.contains('disabled')) {
        return;
    }
    
    selectedSpecs[categoryId] = optionId;
    
    renderSpecSelection();
    updateSpecDisplay();
}

function updateSpecDisplay() {
    const categories = currentSpecs.categories || [];
    const specError = document.getElementById('spec-error');
    
    const allSelected = categories.every(cat => selectedSpecs[cat.id] !== undefined);
    
    if (!allSelected && categories.length > 0) {
        specError.textContent = '请选择完整的规格';
        specError.style.display = 'block';
        currentSku = null;
        return;
    }
    
    if (categories.length === 0) {
        specError.style.display = 'none';
        currentSku = null;
        return;
    }
    
    const matchedSku = currentSpecs.skus.find(sku => {
        if (!sku.spec_values || sku.spec_values.length === 0) return false;
        return categories.every(cat => {
            const specValue = sku.spec_values.find(v => v.category_id === cat.id);
            return specValue && selectedSpecs[cat.id] === specValue.option_id;
        });
    });
    
    if (matchedSku) {
        if (matchedSku.stock <= 0) {
            specError.textContent = '该规格暂无库存';
            specError.style.display = 'block';
            currentSku = null;
            return;
        }
        
        specError.style.display = 'none';
        currentSku = matchedSku;
        
        if (matchedSku.image) {
            document.getElementById('detail-image').src = matchedSku.image;
        }
        
        document.getElementById('detail-price').textContent = matchedSku.price.toFixed(2);
        document.getElementById('detail-stock').textContent = matchedSku.stock;
        
        const originalPriceEl = document.getElementById('detail-original-price');
        if (matchedSku.original_price && matchedSku.original_price > matchedSku.price) {
            originalPriceEl.querySelector('span').textContent = matchedSku.original_price.toFixed(2);
            originalPriceEl.style.display = 'inline';
        } else {
            originalPriceEl.style.display = 'none';
        }
        
        document.getElementById('purchase-quantity').max = matchedSku.stock;
        const currentQty = parseInt(document.getElementById('purchase-quantity').value) || 1;
        if (currentQty > matchedSku.stock) {
            document.getElementById('purchase-quantity').value = matchedSku.stock;
        }
        
        updateTotalPrice();
    } else {
        specError.textContent = '该规格组合不存在';
        specError.style.display = 'block';
        currentSku = null;
    }
}

function getSelectedSpecText() {
    const categories = currentSpecs.categories || [];
    const parts = [];
    
    for (const cat of categories) {
        const optionId = selectedSpecs[cat.id];
        if (optionId !== undefined) {
            const option = cat.options.find(o => o.id === optionId);
            if (option) {
                parts.push(`${cat.name}: ${option.name}`);
            }
        }
    }
    
    return parts.join(' | ');
}

function getSelectedSpecImage() {
    if (currentSku && currentSku.image) {
        return currentSku.image;
    }
    
    const categories = currentSpecs.categories || [];
    for (const cat of categories) {
        const optionId = selectedSpecs[cat.id];
        if (optionId !== undefined) {
            const option = cat.options.find(o => o.id === optionId);
            if (option && option.image) {
                return option.image;
            }
        }
    }
    
    return null;
}

function changeQuantity(delta) {
    const input = document.getElementById('purchase-quantity');
    let value = parseInt(input.value) + delta;
    const max = currentProduct ? currentProduct.stock : 999;
    value = Math.max(1, Math.min(value, max));
    input.value = value;
    updateTotalPrice();
}

function updateTotalPrice() {
    const quantity = parseInt(document.getElementById('purchase-quantity').value) || 1;
    let price = currentProduct ? currentProduct.price : 0;
    
    if (currentSku) {
        price = currentSku.price;
    }
    
    const total = price * quantity;
    document.getElementById('total-price').textContent = total.toFixed(2);
}

async function createOrder() {
    if (!currentUser) {
        showToast('请先登录');
        hideModal('product');
        showModal('login');
        return;
    }
    
    const categories = currentSpecs.categories || [];
    const allSelected = categories.every(cat => selectedSpecs[cat.id] !== undefined);
    
    if (categories.length > 0 && !allSelected) {
        showToast('请选择完整的规格');
        return;
    }
    
    if (categories.length > 0 && !currentSku) {
        showToast('该规格组合不存在或暂无库存');
        return;
    }
    
    const quantity = parseInt(document.getElementById('purchase-quantity').value) || 1;
    const stock = currentSku ? currentSku.stock : currentProduct.stock;
    
    if (stock < quantity) {
        showToast('库存不足');
        return;
    }
    
    try {
        const body = {
            product_id: currentProduct.id,
            quantity: quantity
        };
        
        if (currentSku) {
            body.sku_id = currentSku.id;
            body.spec_text = getSelectedSpecText();
            body.spec_image = getSelectedSpecImage();
        }
        
        const response = await fetch('/api/orders/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        
        const data = await response.json();
        
        if (response.ok) {
            pendingOrder = data.order;
            hideModal('product');
            showCheckoutModal();
        } else {
            showToast(data.error || '创建订单失败');
        }
    } catch (error) {
        showToast('创建订单失败，请重试');
    }
}

function showCheckoutModal() {
    if (!pendingOrder) return;
    
    document.getElementById('checkout-image').src = currentProduct.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>';
    document.getElementById('checkout-name').textContent = currentProduct.name;
    document.getElementById('checkout-price').textContent = currentProduct.price.toFixed(2);
    document.getElementById('checkout-quantity').textContent = pendingOrder.quantity;
    document.getElementById('checkout-total').textContent = pendingOrder.total_price.toFixed(2);
    document.getElementById('checkout-balance').textContent = currentUser.balance.toFixed(2);
    
    const balanceRow = document.getElementById('balance-row');
    const payBtn = document.getElementById('pay-btn');
    const rechargeBtn = document.getElementById('recharge-btn');
    
    if (currentUser.balance >= pendingOrder.total_price) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = pendingOrder.total_price - currentUser.balance;
        document.getElementById('checkout-diff').textContent = diff.toFixed(2);
        balanceRow.style.display = 'flex';
        payBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
    }
    
    showModal('checkout');
}

async function payOrder() {
    if (!pendingOrder) return;
    
    try {
        const response = await fetch(`/api/orders/${pendingOrder.id}/pay`, {
            method: 'POST'
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('checkout');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            loadProducts();
            loadOrders();
            pendingOrder = null;
            showToast(`付款成功！订单号: ${data.order_id}`);
        } else {
            if (data.error === '余额不足') {
                showToast(`余额不足！需要 ¥${data.required.toFixed(2)}，当前 ¥${data.current.toFixed(2)}`);
                if (currentUser.balance < pendingOrder.total_price) {
                    const diff = pendingOrder.total_price - currentUser.balance;
                    document.getElementById('checkout-diff').textContent = diff.toFixed(2);
                    document.getElementById('balance-row').style.display = 'flex';
                    document.getElementById('pay-btn').style.display = 'none';
                    document.getElementById('recharge-btn').style.display = 'inline-block';
                }
            } else {
                showToast(data.error || '付款失败');
            }
        }
    } catch (error) {
        showToast('付款失败，请重试');
    }
}

async function payExistingOrder(orderId) {
    try {
        const order = await getQuery('SELECT o.*, p.name, p.price, p.image FROM orders o JOIN products p ON o.product_id = p.id WHERE o.id = ?', [orderId]);
        
        if (!order) {
            showToast('订单不存在');
            return;
        }
        
        pendingOrder = order;
        currentProduct = {
            id: order.product_id,
            name: order.name,
            price: order.price,
            image: order.image
        };
        
        showCheckoutModal();
    } catch (error) {
        showToast('获取订单信息失败');
    }
}

async function loadOrders() {
    try {
        const response = await fetch('/api/orders');
        const orders = await response.json();
        renderOrders(orders);
    } catch (error) {
        console.error('Load orders error:', error);
    }
}

function renderOrders(orders) {
    const container = document.getElementById('orders-container');
    
    if (orders.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📋</div>
                <p>暂无订单</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = orders.map(order => {
        const orderImage = order.spec_image || order.product_image;
        return `
        <div class="order-card">
            <img src="${orderImage || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                 alt="${order.product_name}" class="order-image">
            <div class="order-info">
                <h4>${order.product_name}</h4>
                ${order.spec_text ? `<p class="order-spec">规格: ${order.spec_text}</p>` : ''}
                <p>订单号: #${order.id}</p>
                <p>数量: ${order.quantity} 件</p>
                <p>下单时间: ${new Date(order.created_at).toLocaleString('zh-CN')}</p>
            </div>
            <span class="order-status status-${order.status}">${order.status === 'paid' ? '已付款' : '未付款'}</span>
            <span class="order-total">¥${order.total_price.toFixed(2)}</span>
            ${order.status === 'unpaid' ? `
                <div class="order-actions">
                    <button class="btn btn-primary" onclick="payOrderFromList(${order.id}, ${order.product_id}, '${order.product_name.replace(/'/g, "\\'")}', ${order.product_price}, ${order.quantity}, ${order.total_price})">去付款</button>
                </div>
            ` : ''}
        </div>
    `;}).join('');
}

async function payOrderFromList(orderId, productId, productName, productPrice, quantity, totalPrice) {
    if (!currentUser) {
        showToast('请先登录');
        return;
    }
    
    const response = await fetch('/api/user');
    if (response.ok) {
        const user = await response.json();
        currentUser = user;
        document.getElementById('balance-display').textContent = user.balance.toFixed(2);
    }
    
    pendingOrder = {
        id: orderId,
        quantity: quantity,
        total_price: totalPrice
    };
    
    currentProduct = {
        id: productId,
        name: productName,
        price: productPrice,
        image: null
    };
    
    showCheckoutModal();
}

function editProduct(productId) {
    clearPreview();
    fetch(`/api/products/${productId}`)
        .then(response => response.json())
        .then(product => {
            document.getElementById('edit-product-id').value = product.id;
            document.getElementById('product-name').value = product.name;
            document.getElementById('product-image-url').value = product.image || '';
            document.getElementById('product-stock').value = product.stock;
            document.getElementById('product-price').value = product.price;
            document.getElementById('product-description').value = product.description || '';
            document.getElementById('add-product-title').textContent = '编辑商品';
            showModal('add-product');
        })
        .catch(() => showToast('加载商品信息失败'));
}

function clearProductForm() {
    document.getElementById('edit-product-id').value = '';
    document.getElementById('product-name').value = '';
    document.getElementById('product-image-url').value = '';
    document.getElementById('product-stock').value = '';
    document.getElementById('product-price').value = '';
    document.getElementById('product-description').value = '';
    document.getElementById('add-product-title').textContent = '上架新商品';
    clearPreview();
}

async function handleAddProduct(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-product-id').value;
    const formData = new FormData();
    
    formData.append('name', document.getElementById('product-name').value);
    formData.append('stock', document.getElementById('product-stock').value || 0);
    formData.append('price', document.getElementById('product-price').value);
    formData.append('description', document.getElementById('product-description').value || '');
    
    const imageFile = document.getElementById('product-image-file').files[0];
    const imageUrl = document.getElementById('product-image-url').value;
    
    if (imageFile) {
        formData.append('image', imageFile);
    } else if (imageUrl) {
        formData.append('image_url', imageUrl);
    }
    
    try {
        let response;
        const url = editId ? `/api/products/${editId}` : '/api/products';
        const method = editId ? 'PUT' : 'POST';
        
        response = await fetch(url, {
            method: method,
            body: formData
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('add-product');
            clearProductForm();
            loadAdminProducts();
            loadProducts();
            showToast(editId ? '商品更新成功！' : '商品上架成功！');
        } else {
            showError('product-error', data.error);
        }
    } catch (error) {
        showError('product-error', '操作失败，请重试');
    }
}

async function deleteProduct(productId) {
    if (!confirm('确定要删除这个商品吗？')) return;
    
    try {
        const response = await fetch(`/api/products/${productId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadAdminProducts();
            loadProducts();
            showToast('商品已删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function loadCart() {
    try {
        const response = await fetch('/api/cart');
        if (response.ok) {
            cartData = await response.json();
            updateCartCount();
            renderCart();
        }
    } catch (error) {
        console.error('Load cart error:', error);
    }
}

function updateCartCount() {
    const count = cartData.total || 0;
    const cartBadge = document.getElementById('cart-count');
    if (cartBadge) {
        cartBadge.textContent = count;
        cartBadge.style.display = count > 0 ? 'inline-block' : 'none';
    }
}

function renderCart() {
    const instockContainer = document.getElementById('instock-items');
    const outstockContainer = document.getElementById('outstock-items');
    const cartEmpty = document.getElementById('cart-empty');
    const cartFooter = document.getElementById('cart-footer');

    const instockCount = cartData.inStock ? cartData.inStock.length : 0;
    const outstockCount = cartData.outOfStock ? cartData.outOfStock.length : 0;

    document.getElementById('instock-count').textContent = instockCount;
    document.getElementById('outstock-count').textContent = outstockCount;

    if (instockCount === 0 && outstockCount === 0) {
        cartEmpty.style.display = 'block';
        cartFooter.style.display = 'none';
        instockContainer.innerHTML = '';
        outstockContainer.innerHTML = '';
        return;
    }

    cartEmpty.style.display = 'none';
    cartFooter.style.display = 'flex';

    if (instockCount > 0) {
        instockContainer.innerHTML = cartData.inStock.map(item => `
            <div class="cart-item" data-id="${item.id}" data-type="instock">
                <label class="checkbox-label cart-item-checkbox">
                    <input type="checkbox" class="cart-item-select" data-id="${item.id}" onchange="toggleCartItemSelection(${item.id}, 'instock')" ${selectedInStockItems.has(item.id) ? 'checked' : ''}>
                </label>
                <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                     alt="${item.name}" class="cart-item-image">
                <div class="cart-item-info">
                    <h4 class="cart-item-name" onclick="viewProduct(${item.product_id})">${item.name}</h4>
                    ${item.spec_text ? `<p class="cart-item-spec">${item.spec_text}</p>` : ''}
                    <p class="cart-item-price">¥${item.price.toFixed(2)}</p>
                    <div class="cart-item-quantity">
                        <button class="qty-btn" onclick="updateCartQuantity(${item.id}, ${item.quantity - 1}, ${item.stock})">-</button>
                        <input type="number" class="qty-input" value="${item.quantity}" min="1" max="${item.stock}" 
                               onchange="updateCartQuantity(${item.id}, parseInt(this.value), ${item.stock})">
                        <button class="qty-btn" onclick="updateCartQuantity(${item.id}, ${item.quantity + 1}, ${item.stock})">+</button>
                    </div>
                </div>
                <div class="cart-item-actions">
                    <p class="cart-item-subtotal">¥${(item.price * item.quantity).toFixed(2)}</p>
                    <button class="btn btn-danger btn-small" onclick="removeFromCart(${item.id}, 'instock')">删除</button>
                </div>
            </div>
        `).join('');
    } else {
        instockContainer.innerHTML = '<p class="empty-cart-notice">暂无有货商品</p>';
    }

    if (outstockCount > 0) {
        outstockContainer.innerHTML = cartData.outOfStock.map(item => `
            <div class="cart-item out-of-stock" data-id="${item.id}" data-type="outstock">
                <label class="checkbox-label cart-item-checkbox">
                    <input type="checkbox" class="cart-item-select" data-id="${item.id}" onchange="toggleCartItemSelection(${item.id}, 'outstock')" ${selectedOutOfStockItems.has(item.id) ? 'checked' : ''}>
                </label>
                <div class="out-of-stock-badge">无货</div>
                <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                     alt="${item.name}" class="cart-item-image">
                <div class="cart-item-info">
                    <h4 class="cart-item-name" onclick="viewProduct(${item.product_id})">${item.name}</h4>
                    ${item.spec_text ? `<p class="cart-item-spec">${item.spec_text}</p>` : ''}
                    <p class="cart-item-price">¥${item.price.toFixed(2)}</p>
                    <p class="out-of-stock-text">商品已无货，请删除或等待补货</p>
                </div>
                <div class="cart-item-actions">
                    <button class="btn btn-danger btn-small" onclick="removeFromCart(${item.id}, 'outstock')">删除</button>
                </div>
            </div>
        `).join('');
    } else {
        outstockContainer.innerHTML = '<p class="empty-cart-notice">暂无无货商品</p>';
    }

    updateCartSelectionSummary();
}

function switchCartTab(tab) {
    currentCartTab = tab;
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');

    document.getElementById('cart-instock').style.display = tab === 'inStock' ? 'block' : 'none';
    document.getElementById('cart-outstock').style.display = tab === 'outOfStock' ? 'block' : 'none';
    
    updateCartSelectionSummary();
}

function toggleCartItemSelection(itemId, type) {
    if (type === 'instock') {
        if (selectedInStockItems.has(itemId)) {
            selectedInStockItems.delete(itemId);
        } else {
            selectedInStockItems.add(itemId);
        }
    } else {
        if (selectedOutOfStockItems.has(itemId)) {
            selectedOutOfStockItems.delete(itemId);
        } else {
            selectedOutOfStockItems.add(itemId);
        }
    }
    updateCartSelectionSummary();
}

function toggleSelectAllCart() {
    const selectAll = document.getElementById('select-all-cart').checked;
    
    if (currentCartTab === 'inStock') {
        const itemIds = cartData.inStock ? cartData.inStock.map(item => item.id) : [];
        if (selectAll) {
            itemIds.forEach(id => selectedInStockItems.add(id));
        } else {
            itemIds.forEach(id => selectedInStockItems.delete(id));
        }
    } else {
        const itemIds = cartData.outOfStock ? cartData.outOfStock.map(item => item.id) : [];
        if (selectAll) {
            itemIds.forEach(id => selectedOutOfStockItems.add(id));
        } else {
            itemIds.forEach(id => selectedOutOfStockItems.delete(id));
        }
    }
    
    renderCart();
}

function updateCartSelectionSummary() {
    const inStockItems = cartData.inStock || [];
    const outOfStockItems = cartData.outOfStock || [];
    
    let totalCount = 0;
    let totalPrice = 0;
    
    if (currentCartTab === 'inStock') {
        inStockItems.forEach(item => {
            if (selectedInStockItems.has(item.id)) {
                totalCount += item.quantity;
                totalPrice += item.price * item.quantity;
            }
        });
    } else {
        outOfStockItems.forEach(item => {
            if (selectedOutOfStockItems.has(item.id)) {
                totalCount += item.quantity;
            }
        });
    }

    document.getElementById('selected-count').textContent = totalCount;
    document.getElementById('cart-total-price').textContent = currentCartTab === 'inStock' ? totalPrice.toFixed(2) : '-';

    const selectAllCheckbox = document.getElementById('select-all-cart');
    const checkoutBtn = document.getElementById('cart-checkout-btn');
    
    if (currentCartTab === 'inStock') {
        const allInStockSelected = inStockItems.length > 0 && inStockItems.every(item => selectedInStockItems.has(item.id));
        selectAllCheckbox.checked = allInStockSelected;
        selectAllCheckbox.disabled = false;
        
        if (selectedInStockItems.size > 0) {
            checkoutBtn.disabled = false;
            checkoutBtn.style.opacity = '1';
        } else {
            checkoutBtn.disabled = true;
            checkoutBtn.style.opacity = '0.5';
        }
    } else {
        const allOutOfStockSelected = outOfStockItems.length > 0 && outOfStockItems.every(item => selectedOutOfStockItems.has(item.id));
        selectAllCheckbox.checked = allOutOfStockSelected;
        selectAllCheckbox.disabled = false;
        
        checkoutBtn.disabled = true;
        checkoutBtn.style.opacity = '0.5';
    }
}

async function addToCart(productId, quantity = 1, skuId = null, specText = null, specImage = null) {
    try {
        const body = {
            product_id: productId,
            quantity: quantity
        };
        
        if (skuId) {
            body.sku_id = skuId;
            body.spec_text = specText;
            body.spec_image = specImage;
        }
        
        const response = await fetch('/api/cart/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        
        const data = await response.json();
        
        if (response.ok) {
            await loadCart();
            return { success: true };
        } else {
            return { success: false, error: data.error };
        }
    } catch (error) {
        return { success: false, error: '添加失败，请重试' };
    }
}

async function addToCartFromDetail() {
    if (!currentProduct) return;
    
    const categories = currentSpecs.categories || [];
    const allSelected = categories.every(cat => selectedSpecs[cat.id] !== undefined);
    
    if (categories.length > 0 && !allSelected) {
        showToast('请选择完整的规格');
        return;
    }
    
    if (categories.length > 0 && !currentSku) {
        showToast('该规格组合不存在或暂无库存');
        return;
    }
    
    const quantity = parseInt(document.getElementById('purchase-quantity').value) || 1;
    
    let result;
    if (currentSku) {
        result = await addToCart(
            currentProduct.id, 
            quantity, 
            currentSku.id,
            getSelectedSpecText(),
            getSelectedSpecImage()
        );
    } else {
        result = await addToCart(currentProduct.id, quantity);
    }
    
    if (result.success) {
        showToast('已加入购物车', {
            action: "hideModal('product'); showPage('cart')",
            actionText: '去购物车'
        });
    } else {
        showToast(result.error);
    }
}

async function updateCartQuantity(itemId, quantity, maxStock) {
    if (quantity < 1) quantity = 1;
    if (quantity > maxStock) quantity = maxStock;

    try {
        const response = await fetch(`/api/cart/update/${itemId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ quantity: quantity })
        });
        
        if (response.ok) {
            await loadCart();
        } else {
            const data = await response.json();
            showToast(data.error || '更新失败');
        }
    } catch (error) {
        showToast('更新失败，请重试');
    }
}

async function removeFromCart(itemId, type) {
    if (!confirm('确定要删除这个商品吗？')) return;
    
    try {
        const response = await fetch(`/api/cart/remove/${itemId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            if (type === 'instock') {
                selectedInStockItems.delete(itemId);
            } else {
                selectedOutOfStockItems.delete(itemId);
            }
            await loadCart();
            showToast('已从购物车删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function clearSelectedCart() {
    let currentSelectedItems;
    if (currentCartTab === 'inStock') {
        currentSelectedItems = selectedInStockItems;
    } else {
        currentSelectedItems = selectedOutOfStockItems;
    }
    
    if (currentSelectedItems.size === 0) {
        showToast('请先选择要删除的商品');
        return;
    }
    
    if (!confirm(`确定要删除选中的 ${currentSelectedItems.size} 个商品吗？`)) return;
    
    try {
        for (const itemId of currentSelectedItems) {
            await fetch(`/api/cart/remove/${itemId}`, { method: 'DELETE' });
        }
        currentSelectedItems.clear();
        await loadCart();
        showToast('已删除选中商品');
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function clearAllCart() {
    if (!confirm('确定要清空购物车吗？')) return;
    
    try {
        const response = await fetch('/api/cart/clear', { method: 'DELETE' });
        
        if (response.ok) {
            selectedInStockItems.clear();
            selectedOutOfStockItems.clear();
            await loadCart();
            showToast('购物车已清空');
        } else {
            const data = await response.json();
            showToast(data.error || '清空失败');
        }
    } catch (error) {
        showToast('清空失败，请重试');
    }
}

async function mergeCartAfterLogin() {
    try {
        const response = await fetch('/api/cart/merge', { method: 'POST' });
        if (response.ok) {
            const data = await response.json();
            if (data.merged > 0) {
                showToast(`已合并 ${data.merged} 个商品到购物车`);
            }
            await loadCart();
        }
    } catch (error) {
        console.error('Merge cart error:', error);
    }
}

async function checkoutCart() {
    if (!currentUser) {
        showToast('请先登录');
        showModal('login');
        return;
    }

    if (selectedInStockItems.size === 0) {
        showToast('请先选择要结算的商品');
        return;
    }

    const inStockItems = cartData.inStock || [];
    const selectedInStock = inStockItems.filter(item => selectedInStockItems.has(item.id));
    
    if (selectedInStock.length === 0) {
        showToast('请选择有货的商品进行结算');
        return;
    }

    let totalPrice = 0;
    const itemIds = [];
    const details = [];

    selectedInStock.forEach(item => {
        const itemTotal = item.price * item.quantity;
        totalPrice += itemTotal;
        itemIds.push(item.id);
        details.push({
            name: item.name,
            image: item.image,
            price: item.price,
            quantity: item.quantity,
            total: itemTotal
        });
    });

    pendingCartCheckout = { itemIds, totalPrice, details };

    document.getElementById('cart-checkout-items').innerHTML = details.map(item => `
        <div class="checkout-item">
            <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" alt="${item.name}">
            <div class="checkout-info">
                <h4>${item.name}</h4>
                <p>单价: ¥${item.price.toFixed(2)}</p>
                <p>数量: ${item.quantity} 件</p>
                <p style="font-weight: 600; color: #e74c3c;">小计: ¥${item.total.toFixed(2)}</p>
            </div>
        </div>
    `).join('');

    document.getElementById('cart-checkout-total').textContent = totalPrice.toFixed(2);
    document.getElementById('cart-checkout-balance').textContent = currentUser.balance.toFixed(2);

    const balanceRow = document.getElementById('cart-balance-row');
    const payBtn = document.getElementById('cart-pay-btn');
    const rechargeBtn = document.getElementById('cart-recharge-btn');

    if (currentUser.balance >= totalPrice) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = totalPrice - currentUser.balance;
        document.getElementById('cart-checkout-diff').textContent = diff.toFixed(2);
        balanceRow.style.display = 'flex';
        payBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
    }

    showModal('cart-checkout');
}

async function payCartCheckout() {
    if (!pendingCartCheckout.itemIds || pendingCartCheckout.itemIds.length === 0) {
        showToast('结算数据异常');
        return;
    }

    try {
        const response = await fetch('/api/cart/checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ item_ids: pendingCartCheckout.itemIds })
        });

        const data = await response.json();

        if (response.ok) {
            hideModal('cart-checkout');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            selectedCartItems.clear();
            await loadCart();
            showToast(`付款成功！订单号: ${data.order_ids.join(', ')}`);
        } else {
            if (data.error === '余额不足') {
                showToast(`余额不足！需要 ¥${data.required.toFixed(2)}，当前 ¥${data.current.toFixed(2)}`);
            } else {
                showToast(data.error || '付款失败');
            }
        }
    } catch (error) {
        showToast('付款失败，请重试');
    }
}

function renderProducts(products, containerId, isAdmin) {
    const container = document.getElementById(containerId);
    
    if (products.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📦</div>
                <p>暂无商品</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = products.map(product => `
        <div class="product-card" onclick="${isAdmin ? '' : `viewProduct(${product.id})`}">
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22200%22/><text x=%22100%22 y=%22110%22 text-anchor=%22middle%22 fill=%22%23999%22>暂无图片</text></svg>'}" 
                 alt="${product.name}" class="product-image">
            <div class="product-content">
                <h4 class="product-name">${product.name}</h4>
                <p class="product-price">¥${product.price.toFixed(2)}</p>
                <p class="product-stock ${product.stock <= 10 ? 'low' : ''}">
                    库存: ${product.stock} 件${product.stock <= 10 ? ' (库存紧张)' : ''}
                </p>
                ${isAdmin ? `
                    <div class="admin-card-actions">
                        <button class="btn btn-secondary" onclick="event.stopPropagation(); editProduct(${product.id})">编辑</button>
                        <button class="btn btn-danger" onclick="event.stopPropagation(); deleteProduct(${product.id})">删除</button>
                    </div>
                ` : `
                    <div class="product-actions">
                        <button class="btn btn-secondary" onclick="event.stopPropagation(); quickAddToCart(${product.id})">加入购物车</button>
                        <button class="btn btn-primary" onclick="event.stopPropagation(); viewProduct(${product.id})">查看详情</button>
                    </div>
                `}
            </div>
        </div>
    `).join('');
}

async function quickAddToCart(productId) {
    const result = await addToCart(productId, 1);
    
    if (result.success) {
        showToast('已加入购物车', {
            action: "showPage('cart')",
            actionText: '去购物车'
        });
    } else {
        showToast(result.error);
    }
}

function showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
    document.getElementById(`${page}-page`).style.display = 'block';
    
    if (page === 'shop') {
        loadProducts();
    } else if (page === 'orders') {
        loadOrders();
    } else if (page === 'admin') {
        loadAdminProducts();
    } else if (page === 'cart') {
        loadCart();
    }
}

let currentSpecManageProduct = null;
let pendingSkus = [];

async function openSpecManage(productId, productName) {
    currentSpecManageProduct = { id: productId, name: productName };
    document.getElementById('spec-product-id').value = productId;
    document.getElementById('spec-manage-title').textContent = `规格管理 - ${productName}`;
    
    await loadSpecCategories();
    switchSpecTab('categories');
    showModal('spec-manage');
}

function switchSpecTab(tab) {
    document.querySelectorAll('.spec-tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.spec-tab-content').forEach(content => content.style.display = 'none');
    
    event.target.classList.add('active');
    document.getElementById(`spec-${tab}-tab`).style.display = 'block';
    
    if (tab === 'skus') {
        loadSpecSkus();
    }
}

async function loadSpecCategories() {
    if (!currentSpecManageProduct) return;
    
    try {
        const response = await fetch(`/api/products/${currentSpecManageProduct.id}/specs`);
        const data = await response.json();
        
        currentSpecs = data;
        renderSpecCategories();
    } catch (error) {
        console.error('Load specs error:', error);
        showToast('加载规格失败');
    }
}

function renderSpecCategories() {
    const list = document.getElementById('spec-categories-list');
    const empty = document.getElementById('spec-categories-empty');
    const categories = currentSpecs.categories || [];
    
    if (categories.length === 0) {
        list.style.display = 'none';
        empty.style.display = 'block';
        return;
    }
    
    list.style.display = 'block';
    empty.style.display = 'none';
    
    list.innerHTML = categories.map(cat => `
        <div class="spec-category-card">
            <div class="spec-category-header">
                <h4>${cat.name}</h4>
                <div class="spec-category-actions">
                    <button class="btn btn-secondary btn-small" onclick="editCategory(${cat.id}, '${cat.name}')">编辑</button>
                    <button class="btn btn-danger btn-small" onclick="deleteCategory(${cat.id})">删除</button>
                    <button class="btn btn-info btn-small" onclick="showAddOptionModal(${cat.id})">+ 添加选项</button>
                </div>
            </div>
            <div class="spec-options-grid">
                ${(cat.options || []).map(opt => `
                    <div class="spec-option-item">
                        <div class="spec-option-display">
                            ${opt.image ? `<img src="${opt.image}" class="spec-option-thumb">` : ''}
                            <span class="spec-option-name">${opt.name}</span>
                        </div>
                        <div class="spec-option-actions">
                            <button class="btn-icon" onclick="editOption(${opt.id}, ${cat.id}, '${opt.name}', '${opt.image || ''}')">✏️</button>
                            <button class="btn-icon" onclick="deleteOption(${opt.id})">🗑️</button>
                        </div>
                    </div>
                `).join('')}
                ${(cat.options || []).length === 0 ? '<p class="empty-option-text">暂无选项，请添加</p>' : ''}
            </div>
        </div>
    `).join('');
}

function showAddCategoryModal() {
    document.getElementById('edit-category-id').value = '';
    document.getElementById('category-name').value = '';
    document.getElementById('category-modal-title').textContent = '添加规格类目';
    document.getElementById('category-error').style.display = 'none';
    showModal('add-category');
}

function editCategory(id, name) {
    document.getElementById('edit-category-id').value = id;
    document.getElementById('category-name').value = name;
    document.getElementById('category-modal-title').textContent = '编辑规格类目';
    document.getElementById('category-error').style.display = 'none';
    showModal('add-category');
}

async function saveCategory() {
    const id = document.getElementById('edit-category-id').value;
    const name = document.getElementById('category-name').value.trim();
    const errorEl = document.getElementById('category-error');
    
    if (!name) {
        errorEl.textContent = '请输入类目名称';
        errorEl.style.display = 'block';
        return;
    }
    
    try {
        let response;
        if (id) {
            response = await fetch('/api/spec-categories/' + id, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
        } else {
            response = await fetch('/api/spec-categories', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    product_id: currentSpecManageProduct.id, 
                    name 
                })
            });
        }
        
        if (response.ok) {
            hideModal('add-category');
            await loadSpecCategories();
            showToast(id ? '类目已更新' : '类目已添加');
        } else {
            const data = await response.json();
            errorEl.textContent = data.error || '保存失败';
            errorEl.style.display = 'block';
        }
    } catch (error) {
        console.error('Save category error:', error);
        errorEl.textContent = '保存失败，请重试';
        errorEl.style.display = 'block';
    }
}

async function deleteCategory(id) {
    if (!confirm('确定要删除这个规格类目吗？该类目下的所有选项也将被删除。')) return;
    
    try {
        const response = await fetch('/api/spec-categories/' + id, { method: 'DELETE' });
        if (response.ok) {
            await loadSpecCategories();
            showToast('类目已删除');
        } else {
            showToast('删除失败');
        }
    } catch (error) {
        console.error('Delete category error:', error);
        showToast('删除失败');
    }
}

function showAddOptionModal(categoryId) {
    document.getElementById('edit-option-id').value = '';
    document.getElementById('option-category-id').value = categoryId;
    document.getElementById('option-name').value = '';
    document.getElementById('option-image-file').value = '';
    document.getElementById('option-image-url').value = '';
    document.getElementById('option-modal-title').textContent = '添加规格选项';
    document.getElementById('option-error').style.display = 'none';
    showModal('add-option');
}

function editOption(id, categoryId, name, image) {
    document.getElementById('edit-option-id').value = id;
    document.getElementById('option-category-id').value = categoryId;
    document.getElementById('option-name').value = name;
    document.getElementById('option-image-file').value = '';
    document.getElementById('option-image-url').value = image || '';
    document.getElementById('option-modal-title').textContent = '编辑规格选项';
    document.getElementById('option-error').style.display = 'none';
    showModal('add-option');
}

async function saveOption() {
    const id = document.getElementById('edit-option-id').value;
    const categoryId = document.getElementById('option-category-id').value;
    const name = document.getElementById('option-name').value.trim();
    const imageUrl = document.getElementById('option-image-url').value.trim();
    const imageFile = document.getElementById('option-image-file').files[0];
    const errorEl = document.getElementById('option-error');
    
    if (!name) {
        errorEl.textContent = '请输入选项名称';
        errorEl.style.display = 'block';
        return;
    }
    
    try {
        const formData = new FormData();
        formData.append('name', name);
        if (imageUrl) {
            formData.append('image_url', imageUrl);
        }
        if (imageFile) {
            formData.append('image', imageFile);
        }
        if (!id) {
            formData.append('category_id', categoryId);
        }
        
        let response;
        if (id) {
            response = await fetch('/api/spec-options/' + id, {
                method: 'PUT',
                body: formData
            });
        } else {
            response = await fetch('/api/spec-options', {
                method: 'POST',
                body: formData
            });
        }
        
        if (response.ok) {
            hideModal('add-option');
            await loadSpecCategories();
            showToast(id ? '选项已更新' : '选项已添加');
        } else {
            const data = await response.json();
            errorEl.textContent = data.error || '保存失败';
            errorEl.style.display = 'block';
        }
    } catch (error) {
        console.error('Save option error:', error);
        errorEl.textContent = '保存失败，请重试';
        errorEl.style.display = 'block';
    }
}

async function deleteOption(id) {
    if (!confirm('确定要删除这个规格选项吗？')) return;
    
    try {
        const response = await fetch('/api/spec-options/' + id, { method: 'DELETE' });
        if (response.ok) {
            await loadSpecCategories();
            showToast('选项已删除');
        } else {
            showToast('删除失败');
        }
    } catch (error) {
        console.error('Delete option error:', error);
        showToast('删除失败');
    }
}

async function loadSpecSkus() {
    if (!currentSpecManageProduct) return;
    
    try {
        const response = await fetch(`/api/products/${currentSpecManageProduct.id}/specs`);
        const data = await response.json();
        
        currentSpecs = data;
        
        if (data.skus && data.skus.length > 0) {
            pendingSkus = data.skus.map(sku => ({
                id: sku.id,
                spec_values: sku.spec_values,
                price: sku.price,
                original_price: sku.original_price || null,
                stock: sku.stock,
                image: sku.image || null
            }));
        } else {
            pendingSkus = [];
        }
        
        renderSpecSkus();
    } catch (error) {
        console.error('Load SKUs error:', error);
        showToast('加载 SKU 失败');
    }
}

function generateSkus() {
    const categories = currentSpecs.categories || [];
    
    if (categories.length === 0) {
        showToast('请先添加规格类目和选项');
        return;
    }
    
    const validCategories = categories.filter(cat => cat.options && cat.options.length > 0);
    
    if (validCategories.length === 0) {
        showToast('每个规格类目至少需要一个选项');
        return;
    }
    
    const existingCombos = new Map();
    pendingSkus.forEach(sku => {
        const key = JSON.stringify(sku.spec_values.sort((a, b) => a.category_id - b.category_id));
        existingCombos.set(key, sku);
    });
    
    function cartesian(arrays) {
        return arrays.reduce((a, b) => 
            a.flatMap(x => b.map(y => [...x, y])), [[]]);
    }
    
    const allOptions = validCategories.map(cat => 
        cat.options.map(opt => ({
            category_id: cat.id,
            category_name: cat.name,
            option_id: opt.id,
            option_name: opt.name
        }))
    );
    
    const combinations = cartesian(allOptions);
    
    const newPendingSkus = combinations.map(combo => {
        const specValues = combo.map(c => ({
            category_id: c.category_id,
            category_name: c.category_name,
            option_id: c.option_id,
            option_name: c.option_name
        }));
        
        const key = JSON.stringify(specValues.sort((a, b) => a.category_id - b.category_id));
        
        if (existingCombos.has(key)) {
            return existingCombos.get(key);
        }
        
        return {
            id: null,
            spec_values: specValues,
            price: currentProduct ? currentProduct.price : 0,
            original_price: null,
            stock: 0,
            image: null
        };
    });
    
    pendingSkus = newPendingSkus;
    renderSpecSkus();
    showToast(`已生成 ${pendingSkus.length} 个 SKU 组合`);
}

function clearAllSkus() {
    if (!confirm('确定要清空所有 SKU 吗？')) return;
    
    pendingSkus = [];
    renderSpecSkus();
    showToast('已清空');
}

function renderSpecSkus() {
    const list = document.getElementById('spec-skus-list');
    const empty = document.getElementById('spec-skus-empty');
    const saveSection = document.getElementById('save-skus-section');
    
    if (pendingSkus.length === 0) {
        list.style.display = 'none';
        empty.style.display = 'block';
        saveSection.style.display = 'none';
        return;
    }
    
    list.style.display = 'block';
    empty.style.display = 'none';
    saveSection.style.display = 'block';
    
    list.innerHTML = `
        <table class="sku-table">
            <thead>
                <tr>
                    <th>规格组合</th>
                    <th>售价 (¥)</th>
                    <th>活动价 (¥)</th>
                    <th>库存</th>
                    <th>SKU图片</th>
                    <th>操作</th>
                </tr>
            </thead>
            <tbody>
                ${pendingSkus.map((sku, index) => {
                    const specText = sku.spec_values.map(v => `${v.category_name}: ${v.option_name}`).join(' / ');
                    return `
                        <tr class="sku-row" data-index="${index}">
                            <td class="sku-specs">${specText}</td>
                            <td>
                                <input type="number" class="sku-input sku-price" value="${sku.price}" 
                                       min="0.01" step="0.01" placeholder="售价">
                            </td>
                            <td>
                                <input type="number" class="sku-input sku-original-price" value="${sku.original_price || ''}" 
                                       min="0.01" step="0.01" placeholder="活动价">
                            </td>
                            <td>
                                <input type="number" class="sku-input sku-stock" value="${sku.stock}" 
                                       min="0" placeholder="库存">
                            </td>
                            <td>
                                <div class="sku-image-input">
                                    ${sku.image ? `<img src="${sku.image}" class="sku-thumb-preview">` : ''}
                                    <input type="url" class="sku-input sku-image" value="${sku.image || ''}" 
                                           placeholder="图片URL">
                                </div>
                            </td>
                            <td>
                                <button class="btn btn-danger btn-small" onclick="removeSkuAt(${index})">移除</button>
                            </td>
                        </tr>
                    `;
                }).join('')}
            </tbody>
        </table>
    `;
}

function removeSkuAt(index) {
    pendingSkus.splice(index, 1);
    renderSpecSkus();
}

async function saveAllSkus() {
    const rows = document.querySelectorAll('.sku-row');
    const skusToSave = [];
    
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const index = parseInt(row.dataset.index);
        const sku = pendingSkus[index];
        
        const price = parseFloat(row.querySelector('.sku-price').value) || 0;
        const originalPrice = row.querySelector('.sku-original-price').value ? parseFloat(row.querySelector('.sku-original-price').value) : null;
        const stock = parseInt(row.querySelector('.sku-stock').value) || 0;
        const image = row.querySelector('.sku-image').value || null;
        
        skusToSave.push({
            id: sku.id,
            spec_values: sku.spec_values,
            price,
            original_price: originalPrice,
            stock,
            image
        });
    }
    
    if (skusToSave.length === 0) {
        showToast('没有可保存的 SKU');
        return;
    }
    
    const invalid = skusToSave.some(s => s.price <= 0);
    if (invalid) {
        showToast('售价必须大于 0');
        return;
    }
    
    try {
        const response = await fetch('/api/skus/batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                product_id: currentSpecManageProduct.id,
                skus: skusToSave
            })
        });
        
        if (response.ok) {
            const data = await response.json();
            showToast(`已保存 ${data.saved_count} 个 SKU`);
            await loadSpecSkus();
        } else {
            const errorData = await response.json();
            showToast(errorData.error || '保存失败');
        }
    } catch (error) {
        console.error('Save SKUs error:', error);
        showToast('保存失败，请重试');
    }
}

function clearErrors() {
    document.querySelectorAll('.error-msg').forEach(el => {
        el.style.display = 'none';
        el.textContent = '';
    });
}
