let currentUser = null;
let currentProduct = null;
let pendingOrder = null;
let cartData = { inStock: [], outOfStock: [], total: 0 };
let selectedInStockItems = new Set();
let selectedOutOfStockItems = new Set();
let pendingCartCheckout = { itemIds: [], totalPrice: 0, details: [] };
let currentCartTab = 'inStock';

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
    
    const shipForm = document.getElementById('ship-form');
    if (shipForm) {
        shipForm.addEventListener('submit', handleShipOrder);
    }
    
    const refundForm = document.getElementById('refund-form');
    if (refundForm) {
        refundForm.addEventListener('submit', handleApplyRefund);
    }
}

function getStatusText(status) {
    const statusMap = {
        'unpaid': '待付款',
        'paid': '待发货',
        'shipped': '待收货',
        'delivered': '已完成',
        'refunding': '退款中',
        'refunded': '已退款'
    };
    return statusMap[status] || status;
}

function getStatusClass(status) {
    return `status-${status}`;
}

function switchAdminTab(tab) {
    document.querySelectorAll('.admin-tab').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    document.getElementById('admin-products-section').style.display = tab === 'products' ? 'block' : 'none';
    document.getElementById('admin-orders-section').style.display = tab === 'orders' ? 'block' : 'none';
    
    if (tab === 'orders') {
        loadAdminOrders();
    } else {
        loadAdminProducts();
    }
}

async function loadAdminOrders(status = null) {
    try {
        let url = '/api/orders';
        if (status && status !== 'all') {
            url += `?status=${status}`;
        }
        const response = await fetch(url);
        const orders = await response.json();
        renderAdminOrders(orders);
    } catch (error) {
        console.error('Load admin orders error:', error);
    }
}

function renderAdminOrders(orders) {
    const container = document.getElementById('admin-orders-container');
    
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
        const orderActions = getAdminOrderActions(order);
        const logisticsInfo = getLogisticsInfo(order);
        
        return `
        <div class="order-card admin-order-card">
            <div class="order-card-header">
                <span class="order-user">用户: ${order.user_name || '未知'}</span>
                <span class="order-time">下单时间: ${new Date(order.created_at).toLocaleString('zh-CN')}</span>
            </div>
            <div class="order-card-body">
                <img src="${order.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                     alt="${order.product_name}" class="order-image">
                <div class="order-info">
                    <h4>${order.product_name}</h4>
                    <p>订单号: #${order.id}</p>
                    <p>数量: ${order.quantity} 件</p>
                    <p>单价: ¥${order.product_price ? order.product_price.toFixed(2) : '0.00'}</p>
                    ${logisticsInfo ? `<p class="logistics-info">${logisticsInfo}</p>` : ''}
                </div>
            </div>
            <div class="order-card-footer">
                <span class="order-status ${getStatusClass(order.status)}">${getStatusText(order.status)}</span>
                <span class="order-total">订单金额: ¥${order.total_price.toFixed(2)}</span>
                ${orderActions}
            </div>
        </div>
    `}).join('');
}

function getAdminOrderActions(order) {
    let actions = [];
    
    if (order.status === 'paid') {
        actions.push(`<button class="btn btn-primary" onclick="openShipModal(${order.id})">发货</button>`);
    }
    
    if (order.status === 'refunding') {
        actions.push(`<button class="btn btn-primary" onclick="openRefundReviewModal(${order.id})">审核退款</button>`);
    }
    
    if (actions.length === 0) {
        return '';
    }
    
    return `<div class="order-actions">${actions.join('')}</div>`;
}

function getLogisticsInfo(order) {
    if (order.shipping_company && order.tracking_number) {
        return `物流: ${order.shipping_company} - ${order.tracking_number}`;
    }
    if (order.return_logistics_company && order.return_tracking_number) {
        return `退货物流: ${order.return_logistics_company} - ${order.return_tracking_number}`;
    }
    return null;
}

function openShipModal(orderId) {
    document.getElementById('ship-order-id').value = orderId;
    document.getElementById('shipping-company').value = '';
    document.getElementById('tracking-number').value = '';
    document.getElementById('ship-error').style.display = 'none';
    showModal('ship');
}

async function handleShipOrder(e) {
    e.preventDefault();
    
    const orderId = document.getElementById('ship-order-id').value;
    const shippingCompany = document.getElementById('shipping-company').value;
    const trackingNumber = document.getElementById('tracking-number').value;
    
    if (!shippingCompany || !trackingNumber) {
        showError('ship-error', '请填写物流公司和物流单号');
        return;
    }
    
    try {
        const response = await fetch(`/api/orders/${orderId}/ship`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                shipping_company: shippingCompany, 
                tracking_number: trackingNumber 
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('ship');
            loadAdminOrders(currentAdminOrderFilter);
            showToast('发货成功！');
        } else {
            showError('ship-error', data.error);
        }
    } catch (error) {
        showError('ship-error', '发货失败，请重试');
    }
}

function openRefundReviewModal(orderId) {
    window.currentRefundReviewType = 'admin';
    fetch('/api/orders')
        .then(response => response.json())
        .then(orders => {
            const order = orders.find(o => o.id === orderId);
            if (order) {
                document.getElementById('review-order-id').value = order.id;
                document.getElementById('review-order-info').innerHTML = `
                    <p>订单号: #${order.id}</p>
                    <p>商品: ${order.product_name}</p>
                    <p>数量: ${order.quantity} 件</p>
                    <p>金额: ¥${order.total_price.toFixed(2)}</p>
                `;
                document.getElementById('review-refund-reason').textContent = order.refund_reason || '无';
                
                const returnSection = document.getElementById('review-return-logistics');
                if (order.return_logistics_company && order.return_tracking_number) {
                    returnSection.style.display = 'block';
                    document.getElementById('review-return-info').textContent = 
                        `${order.return_logistics_company} - ${order.return_tracking_number}`;
                } else {
                    returnSection.style.display = 'none';
                }
                
                document.getElementById('reject-reason').value = '';
                showModal('refund-review');
            }
        })
        .catch(() => showToast('加载订单信息失败'));
}

async function approveRefund() {
    const orderId = document.getElementById('review-order-id').value;
    
    const isSeller = window.currentRefundReviewType === 'seller';
    const apiUrl = isSeller 
        ? `/api/seller/orders/${orderId}/approve-refund`
        : `/api/orders/${orderId}/approve-refund`;
    
    try {
        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('refund-review');
            if (isSeller) {
                loadSellerOrders(currentSellerOrderFilter);
            } else {
                loadAdminOrders(currentAdminOrderFilter);
            }
            showToast('退款已通过，款项已退回用户账户');
        } else {
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        showToast('操作失败，请重试');
    }
}

async function rejectRefund() {
    const orderId = document.getElementById('review-order-id').value;
    const rejectReason = document.getElementById('reject-reason').value;
    
    if (!rejectReason.trim()) {
        showToast('请填写拒绝原因');
        return;
    }
    
    const isSeller = window.currentRefundReviewType === 'seller';
    const apiUrl = isSeller 
        ? `/api/seller/orders/${orderId}/reject-refund`
        : `/api/orders/${orderId}/reject-refund`;
    
    try {
        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reject_reason: rejectReason })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('refund-review');
            if (isSeller) {
                loadSellerOrders(currentSellerOrderFilter);
            } else {
                loadAdminOrders(currentAdminOrderFilter);
            }
            showToast('已拒绝退款申请');
        } else {
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        showToast('操作失败，请重试');
    }
}

let currentOrderFilter = 'all';
let currentAdminOrderFilter = 'all';

function filterOrders(status, isAdmin) {
    if (isAdmin) {
        currentAdminOrderFilter = status;
    } else {
        currentOrderFilter = status;
    }
    
    const container = isAdmin ? document.getElementById('admin-orders-section') : document.getElementById('user-order-filters');
    const buttons = container.querySelectorAll('.filter-btn');
    
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    if (isAdmin) {
        loadAdminOrders(status);
    } else {
        loadOrders(status);
    }
}

async function loadOrders(status = null) {
    try {
        let url = '/api/orders';
        if (status && status !== 'all') {
            url += `?status=${status}`;
        }
        const response = await fetch(url);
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
        const orderActions = getUserOrderActions(order);
        const logisticsInfo = getLogisticsInfo(order);
        
        let reasonDisplay = '';
        if (order.refund_reason) {
            if (order.status === 'refunding') {
                reasonDisplay = `<p class="refund-reason">退款申请中: ${order.refund_reason}</p>`;
            } else if (order.status === 'paid' || order.status === 'shipped') {
                reasonDisplay = `<p class="refund-reason" style="background: rgba(231, 76, 60, 0.1); color: #e74c3c; border-left-color: #e74c3c;">退款被拒绝: ${order.refund_reason}</p>`;
            } else if (order.status === 'refunded') {
                reasonDisplay = `<p class="refund-reason" style="background: rgba(46, 204, 113, 0.1); color: #27ae60; border-left-color: #27ae60;">已退款: ${order.refund_reason}</p>`;
            }
        }
        
        return `
        <div class="order-card">
            <img src="${order.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                 alt="${order.product_name}" class="order-image">
            <div class="order-info">
                <h4>${order.product_name}</h4>
                <p>订单号: #${order.id}</p>
                <p>数量: ${order.quantity} 件</p>
                <p>下单时间: ${new Date(order.created_at).toLocaleString('zh-CN')}</p>
                ${logisticsInfo ? `<p class="logistics-info">${logisticsInfo}</p>` : ''}
                ${reasonDisplay}
            </div>
            <span class="order-status ${getStatusClass(order.status)}">${getStatusText(order.status)}</span>
            <span class="order-total">¥${order.total_price.toFixed(2)}</span>
            ${orderActions}
        </div>
    `}).join('');
}

function getUserOrderActions(order) {
    let actions = [];
    
    if (order.status === 'unpaid') {
        actions.push(`<button class="btn btn-primary" onclick="payOrderFromList(${order.id}, ${order.product_id}, '${order.product_name.replace(/'/g, "\\'")}', ${order.product_price}, ${order.quantity}, ${order.total_price})">去付款</button>`);
    }
    
    if (order.status === 'shipped') {
        actions.push(`<button class="btn btn-primary" onclick="confirmReceive(${order.id})">确认收货</button>`);
    }
    
    if (order.status === 'paid' || order.status === 'shipped') {
        actions.push(`<button class="btn btn-secondary" onclick="openRefundModal(${order.id}, '${order.status}')">申请退款</button>`);
    }
    
    if (actions.length === 0) {
        return '';
    }
    
    return `<div class="order-actions">${actions.join('')}</div>`;
}

async function confirmReceive(orderId) {
    if (!confirm('确认已收到货物吗？')) return;
    
    try {
        const response = await fetch(`/api/orders/${orderId}/confirm-receive`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        const data = await response.json();
        
        if (response.ok) {
            loadOrders(currentOrderFilter);
            showToast('确认收货成功，订单已完成');
        } else {
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        showToast('操作失败，请重试');
    }
}

function openRefundModal(orderId, status) {
    document.getElementById('refund-order-id').value = orderId;
    document.getElementById('refund-order-status').value = status;
    document.getElementById('refund-reason').value = '';
    document.getElementById('return-logistics-company').value = '';
    document.getElementById('return-tracking-number').value = '';
    document.getElementById('refund-error').style.display = 'none';
    
    const returnSection = document.getElementById('return-logistics-section');
    returnSection.style.display = status === 'shipped' ? 'block' : 'none';
    
    showModal('refund');
}

async function handleApplyRefund(e) {
    e.preventDefault();
    
    const orderId = document.getElementById('refund-order-id').value;
    const status = document.getElementById('refund-order-status').value;
    const refundReason = document.getElementById('refund-reason').value;
    const returnLogisticsCompany = document.getElementById('return-logistics-company').value;
    const returnTrackingNumber = document.getElementById('return-tracking-number').value;
    
    if (!refundReason.trim()) {
        showError('refund-error', '请填写退款原因');
        return;
    }
    
    if (status === 'shipped' && (!returnLogisticsCompany || !returnTrackingNumber)) {
        showError('refund-error', '已发货订单请填写退货物流信息');
        return;
    }
    
    try {
        const response = await fetch(`/api/orders/${orderId}/apply-refund`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                refund_reason: refundReason,
                return_logistics_company: status === 'shipped' ? returnLogisticsCompany : null,
                return_tracking_number: status === 'shipped' ? returnTrackingNumber : null
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('refund');
            loadOrders(currentOrderFilter);
            if (data.immediately_refunded) {
                const userResponse = await fetch('/api/user');
                if (userResponse.ok) {
                    const user = await userResponse.json();
                    setLoggedInUser(user);
                }
            }
            showToast(data.message || '退款申请已提交，等待审核');
        } else {
            showError('refund-error', data.error);
        }
    } catch (error) {
        showError('refund-error', '提交失败，请重试');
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
    } else if (page === 'seller') {
        loadSellerProducts();
    } else if (page === 'coupons') {
        loadUserCoupons('unused');
    }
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
    
    if (user.is_seller) {
        document.getElementById('seller-btn').style.display = 'inline-block';
        document.getElementById('apply-seller-btn').style.display = 'none';
    } else {
        document.getElementById('seller-btn').style.display = 'none';
        document.getElementById('apply-seller-btn').style.display = 'inline-block';
    }
}

function setupEventListeners() {
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('recharge-form').addEventListener('submit', handleRecharge);
    document.getElementById('add-product-form').addEventListener('submit', handleAddProduct);
    
    const shipForm = document.getElementById('ship-form');
    if (shipForm) {
        shipForm.addEventListener('submit', handleShipOrder);
    }
    
    const refundForm = document.getElementById('refund-form');
    if (refundForm) {
        refundForm.addEventListener('submit', handleApplyRefund);
    }
    
    const applySellerForm = document.getElementById('apply-seller-form');
    if (applySellerForm) {
        applySellerForm.addEventListener('submit', handleApplySeller);
    }
    
    const sellerAddProductForm = document.getElementById('seller-add-product-form');
    if (sellerAddProductForm) {
        sellerAddProductForm.addEventListener('submit', handleSellerAddProduct);
    }
    
    const sellerCreateCouponForm = document.getElementById('seller-create-coupon-form');
    if (sellerCreateCouponForm) {
        sellerCreateCouponForm.addEventListener('submit', handleSellerCreateCoupon);
    }
    
    const sellerShipForm = document.getElementById('seller-ship-form');
    if (sellerShipForm) {
        sellerShipForm.addEventListener('submit', handleSellerShipOrder);
    }
    
    const issueCouponForm = document.getElementById('issue-coupon-form');
    if (issueCouponForm) {
        issueCouponForm.addEventListener('submit', handleIssueCoupon);
    }
}

async function handleApplySeller(e) {
    e.preventDefault();
    
    const shopName = document.getElementById('shop-name').value;
    const shopDescription = document.getElementById('shop-description').value;
    const contactName = document.getElementById('contact-name').value;
    const contactPhone = document.getElementById('contact-phone').value;
    const businessLicense = document.getElementById('business-license').value;
    
    try {
        const response = await fetch('/api/seller/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                shop_name: shopName,
                shop_description: shopDescription,
                contact_name: contactName,
                contact_phone: contactPhone,
                business_license: businessLicense
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('apply-seller');
            showToast('入驻申请已提交，请等待审核');
        } else {
            showError('apply-seller-error', data.error);
        }
    } catch (error) {
        showError('apply-seller-error', '提交失败，请重试');
    }
}

function switchSellerTab(tab) {
    document.querySelectorAll('.admin-tab').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    document.getElementById('seller-products-section').style.display = tab === 'products' ? 'block' : 'none';
    document.getElementById('seller-orders-section').style.display = tab === 'orders' ? 'block' : 'none';
    document.getElementById('seller-coupons-section').style.display = tab === 'coupons' ? 'block' : 'none';
    document.getElementById('seller-shop-info-section').style.display = tab === 'shop-info' ? 'block' : 'none';
    
    if (tab === 'products') {
        loadSellerProducts();
    } else if (tab === 'orders') {
        loadSellerOrders();
    } else if (tab === 'coupons') {
        loadSellerCoupons();
    } else if (tab === 'shop-info') {
        loadSellerShopInfo();
    }
}

function switchAdminTab(tab) {
    document.querySelectorAll('.admin-tab').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    document.getElementById('admin-products-section').style.display = tab === 'products' ? 'block' : 'none';
    document.getElementById('admin-orders-section').style.display = tab === 'orders' ? 'block' : 'none';
    document.getElementById('admin-applications-section').style.display = tab === 'applications' ? 'block' : 'none';
    document.getElementById('admin-issue-coupons-section').style.display = tab === 'issue-coupons' ? 'block' : 'none';
    
    if (tab === 'products') {
        loadAdminProducts();
    } else if (tab === 'orders') {
        loadAdminOrders(currentAdminOrderFilter);
    } else if (tab === 'applications') {
        loadSellerApplications('all');
    } else if (tab === 'issue-coupons') {
        loadAdminCoupons();
    }
}

async function loadSellerProducts() {
    try {
        const response = await fetch('/api/seller/products');
        const products = await response.json();
        renderProducts(products, 'seller-products-grid', true);
    } catch (error) {
        console.error('Load seller products error:', error);
    }
}

async function loadSellerOrders(status = 'all') {
    try {
        let url = '/api/seller/orders';
        if (status && status !== 'all') {
            url += `?status=${status}`;
        }
        const response = await fetch(url);
        const orders = await response.json();
        renderSellerOrders(orders);
    } catch (error) {
        console.error('Load seller orders error:', error);
    }
}

function filterSellerOrders(status) {
    currentSellerOrderFilter = status;
    const buttons = document.querySelectorAll('#seller-orders-section .filter-btn');
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    loadSellerOrders(status);
}

function renderSellerOrders(orders) {
    const container = document.getElementById('seller-orders-container');
    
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
        const orderActions = getSellerOrderActions(order);
        const logisticsInfo = getLogisticsInfo(order);
        
        return `
        <div class="order-card admin-order-card">
            <div class="order-card-header">
                <span class="order-user">用户: ${order.user_name || '未知'}</span>
                <span class="order-time">下单时间: ${new Date(order.created_at).toLocaleString('zh-CN')}</span>
            </div>
            <div class="order-card-body">
                <img src="${order.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                     alt="${order.product_name}" class="order-image">
                <div class="order-info">
                    <h4>${order.product_name}</h4>
                    <p>订单号: #${order.id}</p>
                    <p>数量: ${order.quantity} 件</p>
                    <p>单价: ¥${order.product_price ? order.product_price.toFixed(2) : '0.00'}</p>
                    ${logisticsInfo ? `<p class="logistics-info">${logisticsInfo}</p>` : ''}
                </div>
            </div>
            <div class="order-card-footer">
                <span class="order-status ${getStatusClass(order.status)}">${getStatusText(order.status)}</span>
                <span class="order-total">订单金额: ¥${order.total_price.toFixed(2)}</span>
                ${orderActions}
            </div>
        </div>
    `}).join('');
}

function getSellerOrderActions(order) {
    let actions = [];
    
    if (order.status === 'paid') {
        actions.push(`<button class="btn btn-primary" onclick="openSellerShipModal(${order.id})">发货</button>`);
    }
    
    if (order.status === 'refunding') {
        actions.push(`<button class="btn btn-primary" onclick="openSellerRefundReviewModal(${order.id})">审核退款</button>`);
    }
    
    if (actions.length === 0) {
        return '';
    }
    
    return `<div class="order-actions">${actions.join('')}</div>`;
}

function openSellerShipModal(orderId) {
    document.getElementById('seller-ship-order-id').value = orderId;
    document.getElementById('seller-shipping-company').value = '';
    document.getElementById('seller-tracking-number').value = '';
    document.getElementById('seller-ship-error').style.display = 'none';
    showModal('seller-ship');
}

async function handleSellerShipOrder(e) {
    e.preventDefault();
    
    const orderId = document.getElementById('seller-ship-order-id').value;
    const shippingCompany = document.getElementById('seller-shipping-company').value;
    const trackingNumber = document.getElementById('seller-tracking-number').value;
    
    if (!shippingCompany || !trackingNumber) {
        showError('seller-ship-error', '请填写物流公司和物流单号');
        return;
    }
    
    try {
        const response = await fetch(`/api/seller/orders/${orderId}/ship`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                shipping_company: shippingCompany, 
                tracking_number: trackingNumber 
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('seller-ship');
            loadSellerOrders(currentSellerOrderFilter);
            showToast('发货成功！');
        } else {
            showError('seller-ship-error', data.error);
        }
    } catch (error) {
        showError('seller-ship-error', '发货失败，请重试');
    }
}

function openSellerRefundReviewModal(orderId) {
    fetch('/api/seller/orders')
        .then(response => response.json())
        .then(orders => {
            const order = orders.find(o => o.id === orderId);
            if (order) {
                document.getElementById('review-order-id').value = order.id;
                document.getElementById('review-order-info').innerHTML = `
                    <p>订单号: #${order.id}</p>
                    <p>商品: ${order.product_name}</p>
                    <p>数量: ${order.quantity} 件</p>
                    <p>金额: ¥${order.total_price.toFixed(2)}</p>
                `;
                document.getElementById('review-refund-reason').textContent = order.refund_reason || '无';
                
                const returnSection = document.getElementById('review-return-logistics');
                if (order.return_logistics_company && order.return_tracking_number) {
                    returnSection.style.display = 'block';
                    document.getElementById('review-return-info').textContent = 
                        `${order.return_logistics_company} - ${order.return_tracking_number}`;
                } else {
                    returnSection.style.display = 'none';
                }
                
                document.getElementById('reject-reason').value = '';
                window.currentRefundReviewType = 'seller';
                showModal('refund-review');
            }
        })
        .catch(() => showToast('加载订单信息失败'));
}

async function loadSellerCoupons() {
    try {
        const response = await fetch('/api/seller/coupons');
        const coupons = await response.json();
        renderSellerCoupons(coupons);
    } catch (error) {
        console.error('Load seller coupons error:', error);
    }
}

function renderSellerCoupons(coupons) {
    const container = document.getElementById('seller-coupons-container');
    
    if (coupons.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎫</div>
                <p>暂无优惠券</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = coupons.map(coupon => `
        <div class="coupon-card">
            <div class="coupon-left">
                <div class="coupon-value">
                    ${coupon.discount_type === 'fixed' ? '¥' + coupon.discount_value : coupon.discount_value + '%'}
                </div>
                <div class="coupon-type">${coupon.discount_type === 'fixed' ? '满减券' : '折扣券'}</div>
            </div>
            <div class="coupon-right">
                <h4>${coupon.name}</h4>
                <p>最低消费: ¥${coupon.min_order_amount || 0}</p>
                <p>已使用: ${coupon.used_quantity}/${coupon.total_quantity || '不限'}</p>
                <p>状态: ${coupon.status === 'active' ? '有效' : '已停用'}</p>
            </div>
            <div class="coupon-actions">
                <button class="btn btn-secondary" onclick="toggleCouponStatus(${coupon.id}, '${coupon.status}')">
                    ${coupon.status === 'active' ? '停用' : '启用'}
                </button>
                <button class="btn btn-danger" onclick="deleteSellerCoupon(${coupon.id})">删除</button>
            </div>
        </div>
    `).join('');
}

function previewSellerImage(input) {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function(e) {
            document.getElementById('seller-preview-img').src = e.target.result;
            document.getElementById('seller-image-preview').style.display = 'block';
            document.getElementById('seller-product-image-url').value = '';
        };
        reader.readAsDataURL(input.files[0]);
    }
}

function clearSellerPreview() {
    document.getElementById('seller-product-image-file').value = '';
    document.getElementById('seller-preview-img').src = '';
    document.getElementById('seller-image-preview').style.display = 'none';
}

function clearSellerProductForm() {
    document.getElementById('seller-edit-product-id').value = '';
    document.getElementById('seller-product-name').value = '';
    document.getElementById('seller-product-image-url').value = '';
    document.getElementById('seller-product-stock').value = '';
    document.getElementById('seller-product-price').value = '';
    document.getElementById('seller-product-description').value = '';
    document.getElementById('seller-add-product-title').textContent = '上架新商品';
    clearSellerPreview();
}

function editSellerProduct(productId) {
    clearSellerPreview();
    fetch(`/api/seller/products/${productId}`)
        .then(response => response.json())
        .then(product => {
            document.getElementById('seller-edit-product-id').value = product.id;
            document.getElementById('seller-product-name').value = product.name;
            document.getElementById('seller-product-image-url').value = product.image || '';
            document.getElementById('seller-product-stock').value = product.stock;
            document.getElementById('seller-product-price').value = product.price;
            document.getElementById('seller-product-description').value = product.description || '';
            document.getElementById('seller-add-product-title').textContent = '编辑商品';
            showModal('seller-add-product');
        })
        .catch(() => showToast('加载商品信息失败'));
}

async function handleSellerAddProduct(e) {
    e.preventDefault();
    
    const editId = document.getElementById('seller-edit-product-id').value;
    const formData = new FormData();
    
    formData.append('name', document.getElementById('seller-product-name').value);
    formData.append('stock', document.getElementById('seller-product-stock').value || 0);
    formData.append('price', document.getElementById('seller-product-price').value);
    formData.append('description', document.getElementById('seller-product-description').value || '');
    
    const imageFile = document.getElementById('seller-product-image-file').files[0];
    const imageUrl = document.getElementById('seller-product-image-url').value;
    
    if (imageFile) {
        formData.append('image', imageFile);
    } else if (imageUrl) {
        formData.append('image_url', imageUrl);
    }
    
    try {
        let response;
        const url = editId ? `/api/seller/products/${editId}` : '/api/seller/products';
        const method = editId ? 'PUT' : 'POST';
        
        response = await fetch(url, {
            method: method,
            body: formData
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('seller-add-product');
            clearSellerProductForm();
            loadSellerProducts();
            loadProducts();
            showToast(editId ? '商品更新成功！' : '商品上架成功！');
        } else {
            showError('seller-product-error', data.error);
        }
    } catch (error) {
        showError('seller-product-error', '操作失败，请重试');
    }
}

async function deleteSellerProduct(productId) {
    if (!confirm('确定要删除这个商品吗？')) return;
    
    try {
        const response = await fetch(`/api/seller/products/${productId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadSellerProducts();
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

async function loadSellerShopInfo() {
    try {
        const response = await fetch('/api/seller/shop');
        const shop = await response.json();
        renderSellerShopInfo(shop);
    } catch (error) {
        console.error('Load seller shop info error:', error);
    }
}

function renderSellerShopInfo(shop) {
    const container = document.getElementById('shop-info-container');
    
    container.innerHTML = `
        <div class="shop-info-card">
            <div class="shop-info-header">
                <h3>${shop.name}</h3>
                <span class="shop-status ${shop.status}">${shop.status === 'active' ? '营业中' : '已关闭'}</span>
            </div>
            <div class="shop-info-body">
                <p><strong>店铺描述:</strong> ${shop.description || '暂无描述'}</p>
                <p><strong>店主:</strong> ${shop.owner_name}</p>
                <p><strong>创建时间:</strong> ${new Date(shop.created_at).toLocaleString('zh-CN')}</p>
            </div>
        </div>
    `;
}

async function handleSellerCreateCoupon(e) {
    e.preventDefault();
    
    const name = document.getElementById('coupon-name').value;
    const discountType = document.getElementById('coupon-discount-type').value;
    const discountValue = document.getElementById('coupon-discount-value').value;
    const minAmount = document.getElementById('coupon-min-amount').value;
    const totalQuantity = document.getElementById('coupon-total-quantity').value;
    const validFrom = document.getElementById('coupon-valid-from').value;
    const validTo = document.getElementById('coupon-valid-to').value;
    
    try {
        const response = await fetch('/api/seller/coupons', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name,
                discount_type: discountType,
                discount_value: parseFloat(discountValue),
                min_order_amount: parseFloat(minAmount) || 0,
                total_quantity: parseInt(totalQuantity) || 0,
                valid_from: validFrom || null,
                valid_to: validTo || null
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('seller-create-coupon');
            document.getElementById('seller-create-coupon-form').reset();
            loadSellerCoupons();
            showToast('优惠券创建成功！券码: ' + data.code);
        } else {
            showError('create-coupon-error', data.error);
        }
    } catch (error) {
        showError('create-coupon-error', '创建失败，请重试');
    }
}

async function toggleCouponStatus(couponId, currentStatus) {
    const newStatus = currentStatus === 'active' ? 'inactive' : 'active';
    
    try {
        const response = await fetch(`/api/seller/coupons/${couponId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        });
        
        if (response.ok) {
            loadSellerCoupons();
            showToast(`优惠券已${newStatus === 'active' ? '启用' : '停用'}`);
        } else {
            const data = await response.json();
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        showToast('操作失败，请重试');
    }
}

async function deleteSellerCoupon(couponId) {
    if (!confirm('确定要删除这个优惠券吗？')) return;
    
    try {
        const response = await fetch(`/api/seller/coupons/${couponId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadSellerCoupons();
            showToast('优惠券已删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function loadSellerApplications(status) {
    try {
        let url = '/api/admin/seller-applications';
        if (status && status !== 'all') {
            url += `?status=${status}`;
        }
        const response = await fetch(url);
        const applications = await response.json();
        renderSellerApplications(applications);
    } catch (error) {
        console.error('Load seller applications error:', error);
    }
}

function filterApplications(status) {
    currentApplicationFilter = status;
    const buttons = document.querySelectorAll('#admin-applications-section .filter-btn');
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    loadSellerApplications(status);
}

function renderSellerApplications(applications) {
    const container = document.getElementById('admin-applications-container');
    
    if (applications.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📋</div>
                <p>暂无入驻申请</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = applications.map(app => `
        <div class="order-card">
            <div class="order-card-header">
                <span class="order-user">申请人: ${app.applicant_name}</span>
                <span class="order-time">申请时间: ${new Date(app.created_at).toLocaleString('zh-CN')}</span>
            </div>
            <div class="order-card-body">
                <div class="order-info">
                    <h4>${app.shop_name}</h4>
                    <p>店铺描述: ${app.shop_description || '无'}</p>
                    <p>联系人: ${app.contact_name}</p>
                    <p>联系电话: ${app.contact_phone}</p>
                    ${app.business_license ? `<p>营业执照: ${app.business_license}</p>` : ''}
                    ${app.review_comment ? `<p>审核意见: ${app.review_comment}</p>` : ''}
                    ${app.reviewed_at ? `<p>审核时间: ${new Date(app.reviewed_at).toLocaleString('zh-CN')}</p>` : ''}
                </div>
            </div>
            <div class="order-card-footer">
                <span class="order-status ${getStatusClass(app.status)}">${getApplicationStatusText(app.status)}</span>
                ${app.status === 'pending' ? `
                    <div class="order-actions">
                        <button class="btn btn-primary" onclick="openApplicationReviewModal(${app.id})">审核</button>
                    </div>
                ` : ''}
            </div>
        </div>
    `).join('');
}

function getApplicationStatusText(status) {
    const statusMap = {
        'pending': '待审核',
        'approved': '已通过',
        'rejected': '已拒绝'
    };
    return statusMap[status] || status;
}

function openApplicationReviewModal(applicationId) {
    fetch('/api/admin/seller-applications')
        .then(response => response.json())
        .then(applications => {
            const app = applications.find(a => a.id === applicationId);
            if (app) {
                document.getElementById('review-application-id').value = applicationId;
                document.getElementById('review-application-info').innerHTML = `
                    <p>申请人: ${app.applicant_name}</p>
                    <p>店铺名称: ${app.shop_name}</p>
                    <p>店铺描述: ${app.shop_description || '无'}</p>
                    <p>联系人: ${app.contact_name}</p>
                    <p>联系电话: ${app.contact_phone}</p>
                `;
                document.getElementById('review-reject-reason').value = '';
                showModal('application-review');
            }
        })
        .catch(() => showToast('加载申请信息失败'));
}

async function approveApplication() {
    const applicationId = document.getElementById('review-application-id').value;
    
    try {
        const response = await fetch(`/api/admin/seller-applications/${applicationId}/approve`, {
            method: 'POST'
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('application-review');
            loadSellerApplications(currentApplicationFilter);
            await checkAuth();
            showToast('入驻申请已通过，店铺已创建');
        } else {
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        showToast('操作失败，请重试');
    }
}

async function rejectApplication() {
    const applicationId = document.getElementById('review-application-id').value;
    const rejectReason = document.getElementById('review-reject-reason').value;
    
    if (!rejectReason.trim()) {
        showToast('请填写拒绝原因');
        return;
    }
    
    try {
        const response = await fetch(`/api/admin/seller-applications/${applicationId}/reject`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ review_comment: rejectReason })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('application-review');
            loadSellerApplications(currentApplicationFilter);
            showToast('入驻申请已拒绝');
        } else {
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        showToast('操作失败，请重试');
    }
}

async function loadAdminCoupons() {
    try {
        const response = await fetch('/api/seller/coupons');
        const coupons = await response.json();
        
        const select = document.getElementById('issue-coupon-id');
        select.innerHTML = '<option value="">请选择优惠券</option>';
        coupons.forEach(c => {
            select.innerHTML += `<option value="${c.id}">${c.name} (${c.shop_name || '平台券'})</option>`;
        });
    } catch (error) {
        console.error('Load admin coupons error:', error);
    }
}

async function handleIssueCoupon(e) {
    e.preventDefault();
    
    const username = document.getElementById('issue-username').value;
    const couponId = document.getElementById('issue-coupon-id').value;
    
    try {
        const response = await fetch('/api/admin/coupons/issue', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, coupon_id: parseInt(couponId) })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('issue-coupon');
            document.getElementById('issue-coupon-form').reset();
            showToast('优惠券已发放');
        } else {
            showError('issue-coupon-error', data.error);
        }
    } catch (error) {
        showError('issue-coupon-error', '发放失败，请重试');
    }
}

async function loadUserCoupons(status) {
    try {
        let url = '/api/user/coupons';
        if (status) {
            url += `?status=${status}`;
        }
        const response = await fetch(url);
        const coupons = await response.json();
        renderUserCoupons(coupons, status);
    } catch (error) {
        console.error('Load user coupons error:', error);
    }
}

function filterUserCoupons(status) {
    currentUserCouponFilter = status;
    const buttons = document.querySelectorAll('#coupons-page .filter-btn');
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    loadUserCoupons(status);
}

function renderUserCoupons(coupons, status) {
    const container = document.getElementById('user-coupons-container');
    
    if (coupons.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎫</div>
                <p>${status === 'used' ? '暂无已使用的优惠券' : '暂无可用优惠券'}</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = coupons.map(coupon => `
        <div class="coupon-card">
            <div class="coupon-left">
                <div class="coupon-value">
                    ${coupon.discount_type === 'fixed' ? '¥' + coupon.discount_value : coupon.discount_value + '%'}
                </div>
                <div class="coupon-type">${coupon.discount_type === 'fixed' ? '满减券' : '折扣券'}</div>
            </div>
            <div class="coupon-right">
                <h4>${coupon.name}</h4>
                <p>适用店铺: ${coupon.shop_name || '全场通用'}</p>
                <p>最低消费: ¥${coupon.min_order_amount || 0}</p>
                ${coupon.valid_to ? `<p>有效期至: ${new Date(coupon.valid_to).toLocaleString('zh-CN')}</p>` : ''}
                <p class="coupon-code">券码: ${coupon.code}</p>
            </div>
        </div>
    `).join('');
}

async function viewShop(shopId) {
    try {
        const response = await fetch(`/api/shops/${shopId}`);
        const data = await response.json();
        
        document.getElementById('shop-header').innerHTML = `
            <div class="shop-header">
                <div class="shop-header-info">
                    <h2>${data.shop.name}</h2>
                    <p>${data.shop.description || '暂无描述'}</p>
                </div>
            </div>
        `;
        
        renderProducts(data.products, 'shop-products-container', false);
        document.getElementById('shop-detail-page').style.display = 'block';
        document.getElementById('shop-page').style.display = 'none';
        document.getElementById('orders-page').style.display = 'none';
        document.getElementById('cart-page').style.display = 'none';
        document.getElementById('admin-page').style.display = 'none';
        document.getElementById('seller-page').style.display = 'none';
        document.getElementById('coupons-page').style.display = 'none';
    } catch (error) {
        showToast('加载店铺信息失败');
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
                ${product.shop_name && !isAdmin ? `
                    <p class="product-shop" onclick="event.stopPropagation(); viewShop(${product.shop_id})">
                        🏪 ${product.shop_name}
                    </p>
                ` : ''}
                <p class="product-price">¥${product.price.toFixed(2)}</p>
                <p class="product-stock ${product.stock <= 10 ? 'low' : ''}">
                    库存: ${product.stock} 件${product.stock <= 10 ? ' (库存紧张)' : ''}
                </p>
                ${isAdmin ? `
                    <div class="admin-card-actions">
                        <button class="btn btn-secondary" onclick="event.stopPropagation(); ${containerId === 'seller-products-grid' ? `editSellerProduct(${product.id})` : `editProduct(${product.id})`}">编辑</button>
                        <button class="btn btn-danger" onclick="event.stopPropagation(); ${containerId === 'seller-products-grid' ? `deleteSellerProduct(${product.id})` : `deleteProduct(${product.id})`}">删除</button>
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
        const orderActions = getUserOrderActions(order);
        const logisticsInfo = getLogisticsInfo(order);
        
        let reasonDisplay = '';
        if (order.refund_reason) {
            if (order.status === 'refunding') {
                reasonDisplay = `<p class="refund-reason">退款申请中: ${order.refund_reason}</p>`;
            } else if (order.status === 'paid' || order.status === 'shipped') {
                reasonDisplay = `<p class="refund-reason" style="background: rgba(231, 76, 60, 0.1); color: #e74c3c; border-left-color: #e74c3c;">退款被拒绝: ${order.refund_reason}</p>`;
            } else if (order.status === 'refunded') {
                reasonDisplay = `<p class="refund-reason" style="background: rgba(46, 204, 113, 0.1); color: #27ae60; border-left-color: #27ae60;">已退款: ${order.refund_reason}</p>`;
            }
        }
        
        return `
        <div class="order-card">
            <img src="${order.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                 alt="${order.product_name}" class="order-image">
            <div class="order-info">
                <h4>${order.product_name}</h4>
                <p>订单号: #${order.id}</p>
                ${order.shop_name ? `<p class="order-shop">🏪 ${order.shop_name}</p>` : ''}
                <p>数量: ${order.quantity} 件</p>
                <p>下单时间: ${new Date(order.created_at).toLocaleString('zh-CN')}</p>
                ${logisticsInfo ? `<p class="logistics-info">${logisticsInfo}</p>` : ''}
                ${order.discount_amount > 0 ? `<p class="discount-info">优惠: -¥${order.discount_amount.toFixed(2)}</p>` : ''}
                ${reasonDisplay}
            </div>
            <span class="order-status ${getStatusClass(order.status)}">${getStatusText(order.status)}</span>
            <span class="order-total">¥${order.total_price.toFixed(2)}</span>
            ${orderActions}
        </div>
    `}).join('');
}

let currentSellerOrderFilter = 'all';
let currentApplicationFilter = 'all';
let currentUserCouponFilter = 'unused';

