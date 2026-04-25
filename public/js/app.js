let currentUser = null;
let currentProduct = null;
let pendingOrder = null;
let cartData = { inStock: [], outOfStock: [], total: 0 };
let selectedInStockItems = new Set();
let selectedOutOfStockItems = new Set();
let pendingCartCheckout = { itemIds: [], totalPrice: 0, details: [] };
let currentCartTab = 'inStock';
let currentGroupDeal = null;
let currentAdminTab = 'products';
let groupCountdownTimers = {};
let pendingGroupOrder = null;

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
    document.getElementById('group-deal-form').addEventListener('submit', handleSaveGroupDeal);
    
    const dealProductSelect = document.getElementById('deal-product-id');
    if (dealProductSelect) {
        dealProductSelect.addEventListener('change', function() {
            const selectedOption = this.options[this.selectedIndex];
            if (selectedOption && selectedOption.dataset.price) {
                document.getElementById('deal-original-price').value = selectedOption.dataset.price;
            }
        });
    }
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
        const response = await fetch(`/api/products/${productId}`);
        const product = await response.json();
        
        currentProduct = product;
        
        document.getElementById('detail-image').src = product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 300 300%22><rect fill=%22%23f0f0f0%22 width=%22300%22 height=%22300%22/><text x=%22150%22 y=%22160%22 text-anchor=%22middle%22 fill=%22%23999%22 font-size=%2220%22>暂无图片</text></svg>';
        document.getElementById('detail-name').textContent = product.name;
        document.getElementById('detail-price').textContent = product.price.toFixed(2);
        document.getElementById('detail-stock').textContent = product.stock;
        document.getElementById('detail-description').textContent = product.description || '暂无描述';
        document.getElementById('purchase-quantity').value = 1;
        document.getElementById('purchase-quantity').max = product.stock;
        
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
        showToast('加载商品详情失败');
    }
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
    const price = currentProduct ? currentProduct.price : 0;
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
    
    const quantity = parseInt(document.getElementById('purchase-quantity').value) || 1;
    
    if (currentProduct.stock < quantity) {
        showToast('库存不足');
        return;
    }
    
    try {
        const response = await fetch('/api/orders/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                product_id: currentProduct.id,
                quantity: quantity
            })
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
        const isGroupOrder = !!order.group_order_id;
        let groupStatusText = '';
        let groupStatusClass = '';
        
        if (isGroupOrder) {
            const statusMap = {
                'pending': { text: '拼团中', class: 'status-pending' },
                'success': { text: '拼团成功', class: 'status-success' },
                'failed': { text: '拼团失败', class: 'status-cancelled' },
                'refunded': { text: '已退款', class: 'status-cancelled' }
            };
            const statusInfo = statusMap[order.group_order_status] || { text: '未知', class: '' };
            groupStatusText = statusInfo.text;
            groupStatusClass = statusInfo.class;
        }

        return `
        <div class="order-card ${isGroupOrder ? 'group-order-card' : ''}">
            ${isGroupOrder ? '<span class="group-order-label">拼团</span>' : ''}
            <img src="${order.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                 alt="${order.product_name}" class="order-image">
            <div class="order-info">
                <h4>${order.product_name}</h4>
                <p>订单号: #${order.id}</p>
                <p>数量: ${order.quantity} 件</p>
                <p>下单时间: ${new Date(order.created_at).toLocaleString('zh-CN')}</p>
                ${isGroupOrder && order.group_order_status === 'pending' ? `<p style="color: #667eea; font-size: 13px;">已拼 ${order.current_people || 0}/${order.required_people || 0}人</p>` : ''}
            </div>
            <div class="order-status-group">
                ${isGroupOrder ? `<span class="group-status ${groupStatusClass}">${groupStatusText}</span>` : ''}
                <span class="order-status status-${order.status}">${order.status === 'paid' ? '已付款' : '未付款'}</span>
            </div>
            <span class="order-total">¥${order.total_price.toFixed(2)}</span>
            ${order.status === 'unpaid' ? `
                <div class="order-actions">
                    <button class="btn btn-primary" onclick="payOrderFromList(${order.id}, ${order.product_id}, '${order.product_name.replace(/'/g, "\\'")}', ${order.product_price}, ${order.quantity}, ${order.total_price})">去付款</button>
                </div>
            ` : ''}
        </div>
    `;
    }).join('');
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

async function addToCart(productId, quantity = 1) {
    try {
        const response = await fetch('/api/cart/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product_id: productId, quantity: quantity })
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
    
    const quantity = parseInt(document.getElementById('purchase-quantity').value) || 1;
    const result = await addToCart(currentProduct.id, quantity);
    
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
            selectedInStockItems.clear();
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
    } else if (page === 'group-buy') {
        loadGroupDeals();
        if (currentUser) {
            loadMyGroupOrders();
        }
    }
}

function formatDateTimeForInput(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getCountdownText(expireTime) {
    const now = Date.now();
    const expireStr = expireTime.replace(' ', 'T') + 'Z';
    const expire = new Date(expireStr).getTime();
    const diff = expire - now;
    
    if (diff <= 0) {
        return '已过期';
    }
    
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);
    
    if (hours > 0) {
        return `${hours}小时${minutes}分${seconds}秒`;
    } else if (minutes > 0) {
        return `${minutes}分${seconds}秒`;
    } else {
        return `${seconds}秒`;
    }
}

function updateAllCountdowns() {
    const countdownElements = document.querySelectorAll('[data-expire-time]');
    countdownElements.forEach(el => {
        const expireTime = el.dataset.expireTime;
        if (expireTime) {
            const countdownText = getCountdownText(expireTime);
            el.textContent = countdownText;
            
            if (countdownText === '已过期') {
                el.classList.add('expired');
            }
        }
    });
}

setInterval(updateAllCountdowns, 1000);

async function loadGroupDeals() {
    try {
        const response = await fetch('/api/group-deals');
        const deals = await response.json();
        renderGroupDeals(deals);
    } catch (error) {
        console.error('Load group deals error:', error);
        showToast('加载拼团活动失败');
    }
}

function renderGroupDeals(deals) {
    const container = document.getElementById('group-deals-grid');
    
    if (deals.length === 0) {
        container.innerHTML = `
            <div class="empty-state" style="grid-column: 1/-1;">
                <div class="icon">🎉</div>
                <p>暂无拼团活动</p>
                <button class="btn btn-primary" onclick="showPage('shop')">去逛逛</button>
            </div>
        `;
        return;
    }
    
    container.innerHTML = deals.map(deal => {
        const discount = ((deal.original_price - deal.group_price) / deal.original_price * 100).toFixed(0);
        const remainingSlots = deal.remaining_slots > 0 ? deal.remaining_slots : 0;
        
        return `
            <div class="group-deal-card" onclick="viewGroupDeal(${deal.id})">
                <div class="group-card-header">
                    <span class="group-label">拼团</span>
                    <span class="discount-badge">直降${discount}%</span>
                </div>
                <img src="${deal.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22200%22/><text x=%22100%22 y=%22110%22 text-anchor=%22middle%22 fill=%22%23999%22>暂无图片</text></svg>'}" 
                     alt="${deal.product_name}" class="group-deal-image">
                <div class="group-deal-content">
                    <h4 class="group-deal-name">${deal.product_name}</h4>
                    <div class="group-deal-price-row">
                        <span class="group-deal-price">¥${deal.group_price.toFixed(2)}</span>
                        <span class="group-deal-original">¥${deal.original_price.toFixed(2)}</span>
                    </div>
                    <div class="group-deal-meta">
                        <span class="meta-item">${deal.required_people}人成团</span>
                        <span class="meta-item">${deal.duration_hours}小时有效期</span>
                    </div>
                    <div class="group-progress-section">
                        <div class="group-progress-bar">
                            <div class="group-progress-fill" style="width: ${deal.progress}%"></div>
                        </div>
                        <div class="group-progress-text">
                            <span>已拼 ${deal.total_joined} 件</span>
                            <span>剩余 ${remainingSlots} 件</span>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

async function viewGroupDeal(dealId) {
    try {
        const response = await fetch(`/api/group-deals/${dealId}`);
        const deal = await response.json();
        
        currentGroupDeal = deal;
        
        document.getElementById('group-detail-image').src = deal.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 300 300%22><rect fill=%22%23f0f0f0%22 width=%22300%22 height=%22300%22/><text x=%22150%22 y=%22160%22 text-anchor=%22middle%22 fill=%22%23999%22 font-size=%2220%22>暂无图片</text></svg>';
        document.getElementById('group-detail-name').textContent = deal.product_name;
        document.getElementById('group-detail-price').textContent = deal.group_price.toFixed(2);
        document.getElementById('group-detail-original-price').textContent = deal.original_price.toFixed(2);
        document.getElementById('group-detail-people').textContent = deal.required_people + '人';
        document.getElementById('group-detail-duration').textContent = deal.duration_hours + '小时';
        document.getElementById('group-detail-description').textContent = deal.description || '暂无描述';
        
        renderActiveGroups(deal.active_groups, deal.required_people, deal.group_price);
        
        const startBtn = document.getElementById('start-group-btn');
        if (deal.remaining_slots <= 0) {
            startBtn.disabled = true;
            startBtn.textContent = '名额已满';
        } else {
            startBtn.disabled = false;
            startBtn.textContent = '发起拼团';
        }
        
        showModal('group-deal-detail');
    } catch (error) {
        console.error('View group deal error:', error);
        showToast('加载拼团详情失败');
    }
}

function renderActiveGroups(groups, requiredPeople, groupPrice) {
    const container = document.getElementById('active-groups-list');
    
    if (!groups || groups.length === 0) {
        container.innerHTML = `
            <div class="no-groups-hint">
                <p>暂无进行中的拼团单，快来发起第一个吧！</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = groups.map(group => {
        const paidCount = group.paid_count || group.current_people;
        const remaining = group.remaining || 0;
        const isFull = paidCount >= requiredPeople;
        
        return `
            <div class="active-group-item">
                <div class="group-avatars">
                    ${group.participants.slice(0, 5).map((p, i) => `
                        <div class="group-avatar" title="${p.username}">${p.username.charAt(0).toUpperCase()}</div>
                    `).join('')}
                    ${group.participants.length > 5 ? `<div class="group-avatar more">+${group.participants.length - 5}</div>` : ''}
                </div>
                <div class="group-info">
                    <div class="group-initiator">${group.initiator_name} 发起的拼团</div>
                    <div class="group-status-row">
                        <span class="group-people-count">${paidCount}/${requiredPeople}人</span>
                        <span class="group-countdown" data-expire-time="${group.expire_time}">${getCountdownText(group.expire_time)}</span>
                    </div>
                </div>
                <div class="group-action">
                    ${isFull ? 
                        `<button class="btn btn-secondary" disabled>已满</button>` :
                        `<button class="btn btn-primary" onclick="event.stopPropagation(); joinGroupOrder(${group.id}, ${groupPrice})">去拼单</button>`
                    }
                </div>
            </div>
        `;
    }).join('');
}

function closeGroupDealDetail() {
    hideModal('group-deal-detail');
    currentGroupDeal = null;
}

function showGroupCheckout(deal, groupOrderId = null) {
    if (!currentUser) {
        hideModal('group-deal-detail');
        showModal('login');
        return;
    }

    pendingGroupOrder = {
        deal: deal,
        groupOrderId: groupOrderId,
        type: groupOrderId ? 'join' : 'start'
    };

    document.getElementById('group-checkout-image').src = deal.product_image || 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect fill="#f0f0f0" width="200" height="200"/><text x="100" y="110" text-anchor="middle" fill="#999">暂无图片</text></svg>';
    document.getElementById('group-checkout-name').textContent = deal.product_name;
    document.getElementById('group-checkout-price').textContent = deal.group_price.toFixed(2);
    document.getElementById('group-checkout-type').textContent = groupOrderId ? '参与拼团' : `发起拼团（${deal.required_people}人成团）`;
    document.getElementById('group-checkout-total').textContent = deal.group_price.toFixed(2);
    document.getElementById('group-checkout-balance').textContent = currentUser.balance.toFixed(2);

    const balanceRow = document.getElementById('group-balance-row');
    const payBtn = document.getElementById('group-pay-btn');
    const rechargeBtn = document.getElementById('group-recharge-btn');
    const errorDiv = document.getElementById('group-checkout-error');

    if (currentUser.balance < deal.group_price) {
        document.getElementById('group-checkout-diff').textContent = (deal.group_price - currentUser.balance).toFixed(2);
        balanceRow.style.display = 'flex';
        payBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
        errorDiv.style.display = 'none';
    } else {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
        errorDiv.style.display = 'none';
    }

    hideModal('group-deal-detail');
    showModal('group-checkout');
}

async function startGroupBuy() {
    if (!currentUser) {
        hideModal('group-deal-detail');
        showModal('login');
        return;
    }
    
    if (!currentGroupDeal) {
        showToast('拼团活动数据异常');
        return;
    }

    showGroupCheckout(currentGroupDeal);
}

async function confirmGroupPay() {
    if (!pendingGroupOrder) {
        showToast('拼团订单数据异常');
        return;
    }

    const { deal, groupOrderId, type } = pendingGroupOrder;
    
    try {
        let url, body;
        
        if (type === 'start') {
            url = '/api/group-orders/create';
            body = JSON.stringify({ deal_id: deal.id });
        } else {
            url = `/api/group-orders/${groupOrderId}/join`;
            body = JSON.stringify({});
        }

        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: body
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('group-checkout');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            
            if (type === 'start') {
                showToast(`拼团成功！等待其他人参与`);
            } else {
                if (data.group_success) {
                    showToast(`拼团成功！已凑齐${data.current_people}人`);
                } else {
                    showToast(`参与成功！等待成团`);
                }
            }
            
            pendingGroupOrder = null;
            loadGroupDeals();
            loadMyGroupOrders();
        } else {
            if (data.error === '余额不足') {
                showToast(`余额不足！需要 ¥${data.required.toFixed(2)}，当前 ¥${data.current.toFixed(2)}`);
            } else {
                showToast(data.error || '拼团失败');
            }
        }
    } catch (error) {
        console.error('Group pay error:', error);
        showToast('支付失败，请重试');
    }
}

async function joinGroupOrder(groupOrderId, groupPrice) {
    if (!currentUser) {
        hideModal('group-deal-detail');
        showModal('login');
        return;
    }

    if (!currentGroupDeal) {
        showToast('拼团活动数据异常');
        return;
    }

    showGroupCheckout(currentGroupDeal, groupOrderId);
}

async function loadMyGroupOrders() {
    if (!currentUser) return;
    
    try {
        const response = await fetch('/api/my-group-orders');
        const orders = await response.json();
        
        const section = document.getElementById('my-groups-section');
        if (orders.length > 0) {
            section.style.display = 'block';
            renderMyGroupOrders(orders);
        } else {
            section.style.display = 'none';
        }
    } catch (error) {
        console.error('Load my group orders error:', error);
    }
}

function renderMyGroupOrders(orders) {
    const container = document.getElementById('my-group-orders-grid');
    
    container.innerHTML = orders.map(order => {
        const statusText = {
            'pending': '拼团中',
            'success': '拼团成功',
            'failed': '拼团失败',
            'refunded': '已退款'
        }[order.status] || order.status;
        
        const statusClass = {
            'pending': 'status-pending',
            'success': 'status-success',
            'failed': 'status-failed',
            'refunded': 'status-refunded'
        }[order.status] || '';
        
        return `
            <div class="my-group-order-card">
                <img src="${order.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                     alt="${order.product_name}" class="my-group-image">
                <div class="my-group-info">
                    <h4 class="my-group-name">${order.product_name}</h4>
                    <p class="my-group-price">拼团价: ¥${order.group_price.toFixed(2)}</p>
                    <div class="my-group-people">
                        <span>已参与: ${order.paid_count}/${order.required_people}人</span>
                        ${order.status === 'pending' ? `<span class="countdown-small" data-expire-time="${order.expire_time}">${getCountdownText(order.expire_time)}</span>` : ''}
                    </div>
                </div>
                <div class="my-group-status ${statusClass}">${statusText}</div>
            </div>
        `;
    }).join('');
}

function switchAdminTab(tab) {
    currentAdminTab = tab;
    
    document.querySelectorAll('.admin-tab-btn').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    document.querySelectorAll('.admin-section').forEach(section => section.style.display = 'none');
    document.getElementById(`admin-${tab}-section`).style.display = 'block';
    
    if (tab === 'products') {
        loadAdminProducts();
    } else if (tab === 'group-deals') {
        loadAdminGroupDeals();
    }
}

async function loadAdminGroupDeals() {
    try {
        const response = await fetch('/api/admin/group-deals');
        const deals = await response.json();
        renderAdminGroupDeals(deals);
    } catch (error) {
        console.error('Load admin group deals error:', error);
        showToast('加载拼团活动列表失败');
    }
}

function renderAdminGroupDeals(deals) {
    const container = document.getElementById('admin-group-deals-grid');
    
    if (deals.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎉</div>
                <p>暂无拼团活动</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = deals.map(deal => `
        <div class="admin-group-deal-card">
            <div class="admin-group-header">
                <img src="${deal.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 60 60%22><rect fill=%22%23f0f0f0%22 width=%2260%22 height=%2260%22/></svg>'}" 
                     alt="${deal.product_name}" class="admin-group-image">
                <div class="admin-group-info">
                    <h4>${deal.product_name}</h4>
                    <div class="admin-group-prices">
                        <span class="admin-group-price">¥${deal.group_price.toFixed(2)}</span>
                        <span class="admin-group-original">原价 ¥${deal.original_price.toFixed(2)}</span>
                    </div>
                </div>
                <span class="admin-group-status ${deal.is_active ? 'active' : 'inactive'}">
                    ${deal.is_active ? '已启用' : '已禁用'}
                </span>
            </div>
            <div class="admin-group-meta">
                <span>${deal.required_people}人成团</span>
                <span>${deal.duration_hours}小时有效期</span>
                <span>名额: ${deal.stock}件</span>
            </div>
            <div class="admin-group-actions">
                <button class="btn btn-secondary btn-small" onclick="editGroupDeal(${deal.id})">编辑</button>
                <button class="btn btn-small ${deal.is_active ? 'btn-danger' : 'btn-primary'}" 
                        onclick="toggleGroupDeal(${deal.id}, ${deal.is_active ? 0 : 1})">
                    ${deal.is_active ? '禁用' : '启用'}
                </button>
                <button class="btn btn-danger btn-small" onclick="deleteGroupDeal(${deal.id})">删除</button>
            </div>
        </div>
    `).join('');
}

async function showGroupDealForm(deal = null) {
    const products = await fetch('/api/products').then(r => r.json());
    const select = document.getElementById('deal-product-id');
    
    select.innerHTML = '<option value="">请选择商品</option>' + 
        products.map(p => `<option value="${p.id}" data-price="${p.price}" ${deal && deal.product_id === p.id ? 'selected' : ''}>${p.name} (¥${p.price.toFixed(2)})</option>`).join('');
    
    if (deal) {
        document.getElementById('edit-group-deal-id').value = deal.id;
        document.getElementById('group-deal-title').textContent = '编辑拼团活动';
        document.getElementById('deal-group-price').value = deal.group_price;
        document.getElementById('deal-original-price').value = deal.original_price || '';
        document.getElementById('deal-required-people').value = deal.required_people;
        document.getElementById('deal-duration-hours').value = deal.duration_hours;
        document.getElementById('deal-start-time').value = formatDateTimeForInput(deal.start_time);
        document.getElementById('deal-end-time').value = formatDateTimeForInput(deal.end_time);
        document.getElementById('deal-stock').value = deal.stock;
        document.getElementById('deal-is-active').checked = deal.is_active === 1;
    } else {
        document.getElementById('edit-group-deal-id').value = '';
        document.getElementById('group-deal-title').textContent = '新建拼团活动';
        document.getElementById('deal-group-price').value = '';
        document.getElementById('deal-original-price').value = '';
        document.getElementById('deal-required-people').value = 2;
        document.getElementById('deal-duration-hours').value = 24;
        document.getElementById('deal-start-time').value = '';
        document.getElementById('deal-end-time').value = '';
        document.getElementById('deal-stock').value = '';
        document.getElementById('deal-is-active').checked = true;
    }
    
    clearErrors();
    showModal('add-group-deal');
}

async function editGroupDeal(dealId) {
    try {
        const response = await fetch(`/api/admin/group-deals/${dealId}`);
        const deal = await response.json();
        showGroupDealForm(deal);
    } catch (error) {
        console.error('Edit group deal error:', error);
        showToast('加载拼团活动详情失败');
    }
}

async function toggleGroupDeal(dealId, isActive) {
    try {
        const response = await fetch(`/api/admin/group-deals/${dealId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ is_active: isActive })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            showToast(isActive ? '已启用' : '已禁用');
            loadAdminGroupDeals();
        } else {
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        console.error('Toggle group deal error:', error);
        showToast('操作失败，请重试');
    }
}

async function deleteGroupDeal(dealId) {
    if (!confirm('确定要删除这个拼团活动吗？')) return;
    
    try {
        const response = await fetch(`/api/admin/group-deals/${dealId}`, {
            method: 'DELETE'
        });
        
        const data = await response.json();
        
        if (response.ok) {
            showToast('已删除');
            loadAdminGroupDeals();
        } else {
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        console.error('Delete group deal error:', error);
        showToast('删除失败，请重试');
    }
}

async function handleSaveGroupDeal(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-group-deal-id').value;
    const productId = document.getElementById('deal-product-id').value;
    const groupPrice = document.getElementById('deal-group-price').value;
    const requiredPeople = document.getElementById('deal-required-people').value;
    const durationHours = document.getElementById('deal-duration-hours').value;
    const startTime = document.getElementById('deal-start-time').value;
    const endTime = document.getElementById('deal-end-time').value;
    const stock = document.getElementById('deal-stock').value;
    const isActive = document.getElementById('deal-is-active').checked;
    
    if (!productId || !groupPrice) {
        showError('group-deal-error', '商品和拼团价格是必填项');
        return;
    }
    
    try {
        const url = editId ? `/api/admin/group-deals/${editId}` : '/api/admin/group-deals';
        const method = editId ? 'PUT' : 'POST';
        
        const response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                product_id: productId,
                group_price: parseFloat(groupPrice),
                required_people: parseInt(requiredPeople),
                duration_hours: parseInt(durationHours),
                start_time: startTime || null,
                end_time: endTime || null,
                stock: stock ? parseInt(stock) : null,
                is_active: isActive
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('add-group-deal');
            showToast(editId ? '拼团活动更新成功！' : '拼团活动创建成功！');
            loadAdminGroupDeals();
        } else {
            showError('group-deal-error', data.error);
        }
    } catch (error) {
        console.error('Save group deal error:', error);
        showError('group-deal-error', '保存失败，请重试');
    }
}
