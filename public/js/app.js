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
    
    if (order.status === 'paid') {
        const orderData = JSON.stringify(order).replace(/"/g, '&quot;');
        actions.push(`<button class="btn btn-secondary" onclick='openOrderAddressModal(${order.id}, ${orderData})'>修改地址</button>`);
    }
    
    if (order.status === 'delivered') {
        if (order.has_reviewed) {
            if (!order.has_additional_reviewed) {
                actions.push(`<button class="btn btn-secondary" onclick="openAdditionalReviewModal(${order.id})">追评</button>`);
            }
            actions.push(`<button class="btn btn-secondary btn-small" onclick="viewOrderReview(${order.id})">查看评价</button>`);
        } else {
            actions.push(`<button class="btn btn-primary" onclick="openReviewModal(${order.id}, ${order.product_id}, '${order.product_name.replace(/'/g, "\\'")}', '${order.product_image || ''}')">评价</button>`);
        }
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

let currentProductId = null;

async function viewProduct(productId) {
    try {
        currentProductId = productId;
        
        const [productResponse, statsResponse] = await Promise.all([
            fetch(`/api/products/${productId}`),
            fetch(`/api/products/${productId}/reviews/stats`)
        ]);
        
        const product = await productResponse.json();
        const stats = await statsResponse.json();
        
        currentProduct = product;
        
        document.getElementById('detail-image').src = product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 300 300%22><rect fill=%22%23f0f0f0%22 width=%22300%22 height=%22300%22/><text x=%22150%22 y=%22160%22 text-anchor=%22middle%22 fill=%22%23999%22 font-size=%2220%22>暂无图片</text></svg>';
        document.getElementById('detail-name').textContent = product.name;
        document.getElementById('detail-price').textContent = product.price.toFixed(2);
        document.getElementById('detail-stock').textContent = product.stock;
        document.getElementById('detail-description').textContent = product.description || '暂无描述';
        document.getElementById('purchase-quantity').value = 1;
        document.getElementById('purchase-quantity').max = product.stock;
        
        updateTotalPrice();
        
        renderReviewStats(stats);
        
        currentProductReviewFilter = 'all';
        const buttons = document.querySelectorAll('.review-filter-tabs .filter-tab');
        buttons.forEach(btn => {
            btn.classList.remove('active');
            if (btn.textContent === '全部') {
                btn.classList.add('active');
            }
        });
        
        loadProductReviews(productId, 'all', 1);
        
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
        console.error('Load product error:', error);
        showToast('加载商品详情失败');
    }
}

function renderReviewStats(stats) {
    const container = document.getElementById('review-stats');
    
    if (!stats || stats.total === 0) {
        container.innerHTML = `
            <div class="no-reviews-stats">
                <p>暂无评价</p>
            </div>
        `;
        return;
    }
    
    const avgRating = stats.avg_rating || 0;
    const goodRate = stats.total > 0 ? Math.round((stats.good_count / stats.total) * 100) : 0;
    const mediumRate = stats.total > 0 ? Math.round((stats.medium_count / stats.total) * 100) : 0;
    const poorRate = stats.total > 0 ? Math.round((stats.poor_count / stats.total) * 100) : 0;
    
    container.innerHTML = `
        <div class="stats-overview">
            <div class="avg-rating">
                <span class="rating-value">${avgRating.toFixed(1)}</span>
                <span class="rating-stars-display">${'★'.repeat(Math.round(avgRating))}${'☆'.repeat(5 - Math.round(avgRating))}</span>
            </div>
            <div class="total-reviews">
                <span class="count">${stats.total}</span>
                <span class="label">条评价</span>
            </div>
            <div class="good-rate">
                <span class="rate-value">${goodRate}%</span>
                <span class="label">好评率</span>
            </div>
        </div>
        <div class="rating-bars">
            <div class="rating-bar-row">
                <span class="rating-label">好评</span>
                <div class="rating-bar">
                    <div class="rating-bar-fill good" style="width: ${goodRate}%"></div>
                </div>
                <span class="rating-count">${stats.good_count}</span>
            </div>
            <div class="rating-bar-row">
                <span class="rating-label">中评</span>
                <div class="rating-bar">
                    <div class="rating-bar-fill medium" style="width: ${mediumRate}%"></div>
                </div>
                <span class="rating-count">${stats.medium_count}</span>
            </div>
            <div class="rating-bar-row">
                <span class="rating-label">差评</span>
                <div class="rating-bar">
                    <div class="rating-bar-fill poor" style="width: ${poorRate}%"></div>
                </div>
                <span class="rating-count">${stats.poor_count}</span>
            </div>
        </div>
    `;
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
    
    currentCheckoutAddress = null;
    loadCheckoutAddresses();
    
    showModal('checkout');
}

async function payOrder() {
    if (!pendingOrder) return;
    
    if (!currentCheckoutAddress) {
        showToast('请先选择收货地址');
        return;
    }
    
    try {
        const response = await fetch(`/api/orders/${pendingOrder.id}/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                address_id: currentCheckoutAddress.id
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('checkout');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            loadProducts();
            loadOrders();
            pendingOrder = null;
            currentCheckoutAddress = null;
            showToast(`付款成功！订单号: ${data.order_id}`);
        } else {
            if (data.error === '余额不足') {
                showToast(`余额不足！需要 ¥${data.required.toFixed(2)}，当前 ¥${data.current.toFixed(2)}`);
                const totalAmount = pendingOrder.total_price + (await calculateShippingFee(currentCheckoutAddress.province));
                if (currentUser.balance < totalAmount) {
                    const diff = totalAmount - currentUser.balance;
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

    currentCartCheckoutAddress = null;
    
    showModal('cart-checkout');
    
    loadCartCheckoutAddresses();
}

async function payCartCheckout() {
    if (!pendingCartCheckout.itemIds || pendingCartCheckout.itemIds.length === 0) {
        showToast('结算数据异常');
        return;
    }
    
    if (!currentCartCheckoutAddress) {
        showToast('请先选择收货地址');
        return;
    }

    try {
        const response = await fetch('/api/cart/checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                item_ids: pendingCartCheckout.itemIds,
                address_id: currentCartCheckoutAddress.id
            })
        });

        const data = await response.json();

        if (response.ok) {
            hideModal('cart-checkout');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            selectedCartItems.clear();
            currentCartCheckoutAddress = null;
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
        loadSellerNotificationBadge();
    } else if (page === 'coupons') {
        loadUserCoupons('unused');
    } else if (page === 'addresses') {
        loadAddresses();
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
        document.getElementById('seller-btn').style.display = 'none';
        document.getElementById('apply-seller-btn').style.display = 'none';
    } else {
        document.getElementById('admin-btn').style.display = 'none';
        
        if (user.is_seller) {
            document.getElementById('seller-btn').style.display = 'inline-block';
            document.getElementById('apply-seller-btn').style.display = 'none';
        } else {
            document.getElementById('seller-btn').style.display = 'none';
            document.getElementById('apply-seller-btn').style.display = 'inline-block';
        }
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
    
    const reviewForm = document.getElementById('review-form');
    if (reviewForm) {
        reviewForm.addEventListener('submit', handleReviewSubmit);
    }
    
    const additionalReviewForm = document.getElementById('additional-review-form');
    if (additionalReviewForm) {
        additionalReviewForm.addEventListener('submit', handleAdditionalReviewSubmit);
    }
    
    const sellerReplyForm = document.getElementById('seller-reply-form');
    if (sellerReplyForm) {
        sellerReplyForm.addEventListener('submit', handleSellerReply);
    }
    
    setTimeout(() => {
        setupRatingStars();
        setupRatingTypeButtons();
    }, 100);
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
    document.getElementById('seller-reviews-section').style.display = tab === 'reviews' ? 'block' : 'none';
    document.getElementById('seller-notifications-section').style.display = tab === 'notifications' ? 'block' : 'none';
    document.getElementById('seller-coupons-section').style.display = tab === 'coupons' ? 'block' : 'none';
    document.getElementById('seller-shop-info-section').style.display = tab === 'shop-info' ? 'block' : 'none';
    
    if (tab === 'products') {
        loadSellerProducts();
    } else if (tab === 'orders') {
        loadSellerOrders();
    } else if (tab === 'reviews') {
        currentSellerReviewFilter = 'all';
        const buttons = document.querySelectorAll('#seller-reviews-section .filter-tab');
        buttons.forEach(btn => {
            btn.classList.remove('active');
            if (btn.textContent === '全部') {
                btn.classList.add('active');
            }
        });
        loadSellerReviews('all', 1);
    } else if (tab === 'notifications') {
        loadSellerNotifications();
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
    document.getElementById('admin-reviews-section').style.display = tab === 'reviews' ? 'block' : 'none';
    document.getElementById('admin-coupons-section').style.display = tab === 'coupons' ? 'block' : 'none';
    document.getElementById('admin-shop-info-section').style.display = tab === 'shop-info' ? 'block' : 'none';
    document.getElementById('admin-applications-section').style.display = tab === 'applications' ? 'block' : 'none';
    document.getElementById('admin-issue-coupons-section').style.display = tab === 'issue-coupons' ? 'block' : 'none';
    
    if (tab === 'products') {
        loadAdminProducts();
    } else if (tab === 'orders') {
        loadAdminOrders(currentAdminOrderFilter);
    } else if (tab === 'reviews') {
        loadAdminReviews('all', 1);
    } else if (tab === 'coupons') {
        loadAdminSellerCoupons();
    } else if (tab === 'shop-info') {
        loadAdminShopInfo();
    } else if (tab === 'applications') {
        loadSellerApplications('all');
    } else if (tab === 'issue-coupons') {
        loadAdminCoupons();
    }
}

let currentAdminReviewFilter = 'all';
let currentAdminReviewPage = 1;

async function loadAdminReviews(filter = 'all', page = 1) {
    currentAdminReviewFilter = filter;
    currentAdminReviewPage = page;
    
    let url = `/api/seller/reviews?page=${page}&limit=10`;
    
    if (filter === 'has_media') {
        url += '&has_media=true';
    } else if (filter === 'good') {
        url += '&rating_type=good';
    } else if (filter === 'medium') {
        url += '&rating_type=medium';
    } else if (filter === 'poor') {
        url += '&rating_type=poor';
    } else if (filter === 'has_reply') {
        url += '&has_reply=true';
    } else if (filter === 'no_reply') {
        url += '&has_reply=false';
    }
    
    try {
        const response = await fetch(url);
        const data = await response.json();
        
        renderAdminReviews(data.reviews);
        renderAdminReviewPagination(data.total, data.page, data.limit);
    } catch (error) {
        console.error('Load admin reviews error:', error);
    }
}

function renderAdminReviews(reviews) {
    const container = document.getElementById('admin-reviews-container');
    
    if (!reviews || reviews.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">💬</div>
                <p>暂无评价</p>
            </div>
        `;
        return;
    }
    
    const ratingTypeText = {
        'good': '好评',
        'medium': '中评',
        'poor': '差评'
    };
    
    const ratingTypeClass = {
        'good': 'rating-type-good',
        'medium': 'rating-type-medium',
        'poor': 'rating-type-poor'
    };
    
    container.innerHTML = reviews.map(review => {
        let mediasHtml = '';
        if (review.medias && review.medias.length > 0) {
            mediasHtml = `
                <div class="review-medias">
                    <div class="media-grid">
                        ${review.medias.map(media => {
                            const isVideo = media.media_type === 'video';
                            return `
                                <div class="media-item">
                                    ${isVideo ? 
                                        `<video src="${media.media_url}" controls></video>` : 
                                        `<img src="${media.media_url}" alt="评价图片">`
                                    }
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        }
        
        let additionalHtml = '';
        if (review.additional_review) {
            const ar = review.additional_review;
            additionalHtml = `
                <div class="additional-review-section">
                    <div class="additional-review-header">
                        <span class="additional-badge">追评</span>
                    </div>
                    <p class="additional-content">${ar.content || '无追评内容'}</p>
                    ${ar.service_rating ? `<p class="additional-rating">商家服务: ${ar.service_rating}星</p>` : ''}
                    ${ar.logistics_rating ? `<p class="additional-rating">物流速度: ${ar.logistics_rating}星</p>` : ''}
                    <p class="review-time">追评时间: ${new Date(ar.created_at).toLocaleString('zh-CN')}</p>
                </div>
            `;
        }
        
        let sellerReplyHtml = '';
        let replyActionHtml = '';
        if (review.seller_reply) {
            sellerReplyHtml = `
                <div class="seller-reply-section">
                    <div class="reply-header">
                        <span class="reply-badge">已回复</span>
                    </div>
                    <p class="reply-content">${review.seller_reply.content}</p>
                    <p class="review-time">回复时间: ${new Date(review.seller_reply.created_at).toLocaleString('zh-CN')}</p>
                </div>
            `;
        } else {
            replyActionHtml = `
                <div class="review-actions">
                    <button class="btn btn-primary btn-small" onclick="openAdminReplyModal(${review.id})">回复评价</button>
                </div>
            `;
        }
        
        return `
            <div class="review-card">
                <div class="review-header">
                    <div class="review-user-info">
                        <div class="user-avatar">${review.is_anonymous ? '匿名' : (review.user_name ? review.user_name.charAt(0).toUpperCase() : 'U')}</div>
                        <div class="user-detail">
                            <span class="user-name">${review.is_anonymous ? '匿名用户' : (review.user_name || '用户')}</span>
                            <span class="review-time">${new Date(review.created_at).toLocaleString('zh-CN')}</span>
                        </div>
                    </div>
                    <div class="review-rating-info">
                        <span class="rating-badge ${ratingTypeClass[review.rating_type]}">
                            ${ratingTypeText[review.rating_type]}
                        </span>
                        <span class="review-stars">
                            ${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}
                        </span>
                    </div>
                </div>
                
                <div class="review-product-info">
                    <span class="product-name">商品: ${review.product_name || '未知商品'}</span>
                    <span class="order-id">订单号: #${review.order_id}</span>
                </div>
                
                ${review.content ? `<div class="review-content"><p>${review.content}</p></div>` : ''}
                
                ${mediasHtml}
                
                ${additionalHtml}
                
                ${sellerReplyHtml}
                
                ${replyActionHtml}
            </div>
        `;
    }).join('');
}

function renderAdminReviewPagination(total, currentPage, limit) {
    const container = document.getElementById('admin-reviews-pagination');
    const totalPages = Math.ceil(total / limit);
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    let paginationHtml = '<div class="pagination">';
    
    if (currentPage > 1) {
        paginationHtml += `<button class="page-btn" onclick="loadAdminReviews('${currentAdminReviewFilter}', ${currentPage - 1})">上一页</button>`;
    }
    
    for (let i = 1; i <= totalPages; i++) {
        if (i === currentPage) {
            paginationHtml += `<button class="page-btn active">${i}</button>`;
        } else {
            paginationHtml += `<button class="page-btn" onclick="loadAdminReviews('${currentAdminReviewFilter}', ${i})">${i}</button>`;
        }
    }
    
    if (currentPage < totalPages) {
        paginationHtml += `<button class="page-btn" onclick="loadAdminReviews('${currentAdminReviewFilter}', ${currentPage + 1})">下一页</button>`;
    }
    
    paginationHtml += '</div>';
    container.innerHTML = paginationHtml;
}

function filterAdminReviews(filter) {
    const buttons = document.querySelectorAll('#admin-reviews-section .filter-tab');
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    loadAdminReviews(filter, 1);
}

function openAdminReplyModal(reviewId) {
    document.getElementById('seller-reply-review-id').value = reviewId;
    document.getElementById('seller-reply-content').value = '';
    document.getElementById('seller-reply-error').style.display = 'none';
    
    showModal('seller-reply');
}

async function loadAdminSellerCoupons() {
    try {
        const response = await fetch('/api/seller/coupons');
        const coupons = await response.json();
        renderSellerCoupons(coupons, 'admin-coupons-container');
    } catch (error) {
        console.error('Load admin seller coupons error:', error);
    }
}

async function loadAdminShopInfo() {
    try {
        const response = await fetch('/api/seller/shop-info');
        const shop = await response.json();
        renderSellerShopInfo(shop, 'admin-shop-info-container');
    } catch (error) {
        console.error('Load admin shop info error:', error);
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
                    <h4>${order.product_name}${order.address_updated ? '<span style="color: #e74c3c; font-size: 12px; margin-left: 8px;">📍 地址已修改</span>' : ''}</h4>
                    <p>订单号: #${order.id}</p>
                    <p>数量: ${order.quantity} 件</p>
                    <p>单价: ¥${order.product_price ? order.product_price.toFixed(2) : '0.00'}</p>
                    ${logisticsInfo ? `<p class="logistics-info">${logisticsInfo}</p>` : ''}
                    ${order.address_name ? `
                        <p style="font-size: 12px; color: #666; margin-top: 5px; border-top: 1px dashed #ddd; padding-top: 5px;">
                            <strong>收货地址:</strong> ${order.address_name} ${order.address_phone}<br>
                            ${order.address_province || ''} ${order.address_city || ''} ${order.address_district || ''} ${order.address_detail || ''}
                        </p>
                    ` : ''}
                </div>
            </div>
            <div class="order-card-footer">
                <span class="order-status ${getStatusClass(order.status)}">${getStatusText(order.status)}</span>
                <span class="order-total">订单金额: ¥${order.total_price.toFixed(2)}${order.shipping_fee ? ` (含运费 ¥${order.shipping_fee.toFixed(2)})` : ''}</span>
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

function renderSellerCoupons(coupons, containerId = 'seller-coupons-container') {
    const container = document.getElementById(containerId);
    
    if (!coupons || coupons.length === 0) {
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
                <p>编码: ${coupon.code}</p>
            </div>
            <div class="coupon-actions">
                <button class="btn btn-primary" onclick="openSellerIssueCouponModal(${coupon.id})">发放</button>
                <button class="btn btn-secondary" onclick="toggleCouponStatus(${coupon.id}, '${coupon.status}')">
                    ${coupon.status === 'active' ? '停用' : '启用'}
                </button>
                <button class="btn btn-danger" onclick="deleteSellerCoupon(${coupon.id})">删除</button>
            </div>
        </div>
    `).join('');
}

function openSellerIssueCouponModal(couponId) {
    const select = document.getElementById('issue-coupon-id');
    select.innerHTML = `<option value="${couponId}" selected>已选择</option>`;
    showModal('issue-coupon');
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

function renderSellerShopInfo(shop, containerId = 'shop-info-container') {
    const container = document.getElementById(containerId);
    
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
    
    container.innerHTML = products.map(product => {
        const isOfficial = product.is_official === 1 || product.shop_id === 0;
        const officialTag = isOfficial ? '<span class="official-tag">【官方】</span>' : '';
        
        return `
        <div class="product-card" onclick="${isAdmin ? '' : `viewProduct(${product.id})`}">
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22200%22/><text x=%22100%22 y=%22110%22 text-anchor=%22middle%22 fill=%22%23999%22>暂无图片</text></svg>'}" 
                 alt="${product.name}" class="product-image">
            <div class="product-content">
                <h4 class="product-name">${officialTag}${product.name}</h4>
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
    `}).join('');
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

let currentReviewRating = 0;
let currentServiceRating = 0;
let currentLogisticsRating = 0;
let reviewMediaFiles = [];
let additionalMediaFiles = [];

function setupRatingStars() {
    document.querySelectorAll('.rating-stars').forEach(container => {
        const stars = container.querySelectorAll('.star');
        stars.forEach(star => {
            star.addEventListener('click', function() {
                const rating = parseInt(this.dataset.rating);
                const containerId = container.id;
                
                if (containerId === 'review-rating') {
                    currentReviewRating = rating;
                    document.getElementById('review-rating-display').textContent = getRatingText(rating);
                    autoSelectRatingType(rating);
                } else if (containerId === 'service-rating') {
                    currentServiceRating = rating;
                    document.getElementById('service-rating-display').textContent = getRatingText(rating);
                } else if (containerId === 'logistics-rating') {
                    currentLogisticsRating = rating;
                    document.getElementById('logistics-rating-display').textContent = getRatingText(rating);
                }
                
                stars.forEach((s, index) => {
                    if (index < rating) {
                        s.classList.add('active');
                    } else {
                        s.classList.remove('active');
                    }
                });
            });
            
            star.addEventListener('mouseenter', function() {
                const rating = parseInt(this.dataset.rating);
                stars.forEach((s, index) => {
                    if (index < rating) {
                        s.style.color = '#667eea';
                    } else {
                        s.style.color = '';
                    }
                });
            });
            
            star.addEventListener('mouseleave', function() {
                const containerId = container.id;
                let currentRating = 0;
                
                if (containerId === 'review-rating') {
                    currentRating = currentReviewRating;
                } else if (containerId === 'service-rating') {
                    currentRating = currentServiceRating;
                } else if (containerId === 'logistics-rating') {
                    currentRating = currentLogisticsRating;
                }
                
                stars.forEach((s, index) => {
                    s.style.color = '';
                    if (index < currentRating) {
                        s.classList.add('active');
                    } else {
                        s.classList.remove('active');
                    }
                });
            });
        });
    });
}

function getRatingText(rating) {
    const texts = {
        1: '非常差',
        2: '较差',
        3: '一般',
        4: '满意',
        5: '非常满意'
    };
    return texts[rating] || '';
}

function autoSelectRatingType(rating) {
    let type = 'good';
    if (rating <= 1) type = 'poor';
    else if (rating <= 3) type = 'medium';
    
    const buttons = document.querySelectorAll('#review-rating-type .rating-type-btn');
    buttons.forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.type === type) {
            btn.classList.add('active');
        }
    });
}

function setupRatingTypeButtons() {
    const buttons = document.querySelectorAll('#review-rating-type .rating-type-btn');
    buttons.forEach(btn => {
        btn.addEventListener('click', function() {
            buttons.forEach(b => b.classList.remove('active'));
            this.classList.add('active');
        });
    });
}

function openReviewModal(orderId, productId, productName, productImage) {
    document.getElementById('review-order-id').value = orderId;
    document.getElementById('review-product-id').value = productId;
    
    const productInfoHtml = `
        <div class="review-product-card">
            <img src="${productImage || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                 alt="${productName}" class="review-product-image">
            <div class="review-product-detail">
                <h4>${productName}</h4>
            </div>
        </div>
    `;
    document.getElementById('review-product-info').innerHTML = productInfoHtml;
    
    currentReviewRating = 0;
    reviewMediaFiles = [];
    document.getElementById('review-rating-display').textContent = '';
    document.getElementById('review-content').value = '';
    document.getElementById('review-anonymous').checked = false;
    document.getElementById('review-error').style.display = 'none';
    document.getElementById('review-media-preview').innerHTML = '';
    
    const stars = document.querySelectorAll('#review-rating .star');
    stars.forEach(s => s.classList.remove('active'));
    
    const typeButtons = document.querySelectorAll('#review-rating-type .rating-type-btn');
    typeButtons.forEach(b => b.classList.remove('active'));
    
    showModal('review');
}

function openAdditionalReviewModal(orderId) {
    fetch(`/api/orders/${orderId}/review-status`)
        .then(response => response.json())
        .then(data => {
            if (data.review_id) {
                document.getElementById('additional-review-id').value = data.review_id;
                currentServiceRating = 0;
                currentLogisticsRating = 0;
                additionalMediaFiles = [];
                
                document.getElementById('additional-review-content').value = '';
                document.getElementById('additional-review-error').style.display = 'none';
                document.getElementById('additional-media-preview').innerHTML = '';
                document.getElementById('service-rating-display').textContent = '';
                document.getElementById('logistics-rating-display').textContent = '';
                
                const serviceStars = document.querySelectorAll('#service-rating .star');
                const logisticsStars = document.querySelectorAll('#logistics-rating .star');
                serviceStars.forEach(s => s.classList.remove('active'));
                logisticsStars.forEach(s => s.classList.remove('active'));
                
                showModal('additional-review');
            } else {
                showToast('请先对该订单进行评价');
            }
        })
        .catch(() => {
            showToast('获取订单信息失败');
        });
}

function viewOrderReview(orderId) {
    fetch(`/api/orders/${orderId}/review-status`)
        .then(response => response.json())
        .then(data => {
            if (data.review_id) {
                fetch(`/api/reviews/${data.review_id}`)
                    .then(response => response.json())
                    .then(review => {
                        renderReviewDetail(review);
                        showModal('view-review');
                    })
                    .catch(() => {
                        showToast('加载评价详情失败');
                    });
            } else {
                showToast('该订单暂无评价');
            }
        })
        .catch(() => {
            showToast('获取订单信息失败');
        });
}

function renderReviewDetail(review) {
    const container = document.getElementById('view-review-content');
    
    const ratingTypeText = {
        'good': '好评',
        'medium': '中评',
        'poor': '差评'
    };
    
    const ratingTypeClass = {
        'good': 'rating-type-good',
        'medium': 'rating-type-medium',
        'poor': 'rating-type-poor'
    };
    
    let mediasHtml = '';
    if (review.medias && review.medias.length > 0) {
        mediasHtml = `
            <div class="review-medias">
                <h5>评价图片/视频</h5>
                <div class="media-grid">
                    ${review.medias.map(media => {
                        const isVideo = media.media_type === 'video';
                        return `
                            <div class="media-item">
                                ${isVideo ? 
                                    `<video src="${media.media_url}" controls></video>` : 
                                    `<img src="${media.media_url}" alt="评价图片">`
                                }
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }
    
    let additionalHtml = '';
    if (review.additional_review) {
        const ar = review.additional_review;
        let additionalMediasHtml = '';
        if (ar.medias && ar.medias.length > 0) {
            additionalMediasHtml = `
                <div class="additional-medias">
                    <div class="media-grid">
                        ${ar.medias.map(media => {
                            const isVideo = media.media_type === 'video';
                            return `
                                <div class="media-item">
                                    ${isVideo ? 
                                        `<video src="${media.media_url}" controls></video>` : 
                                        `<img src="${media.media_url}" alt="追评图片">`
                                    }
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        }
        
        additionalHtml = `
            <div class="additional-review-section">
                <h4>追评</h4>
                <p class="additional-content">${ar.content || '无追评内容'}</p>
                ${ar.service_rating ? `<p class="additional-rating">商家服务: ${ar.service_rating}星</p>` : ''}
                ${ar.logistics_rating ? `<p class="additional-rating">物流速度: ${ar.logistics_rating}星</p>` : ''}
                ${additionalMediasHtml}
                <p class="review-time">追评时间: ${new Date(ar.created_at).toLocaleString('zh-CN')}</p>
            </div>
        `;
    }
    
    let sellerReplyHtml = '';
    if (review.seller_reply) {
        sellerReplyHtml = `
            <div class="seller-reply-section">
                <h4>商家回复</h4>
                <p class="reply-content">${review.seller_reply.content}</p>
                <p class="review-time">回复时间: ${new Date(review.seller_reply.created_at).toLocaleString('zh-CN')}</p>
            </div>
        `;
    }
    
    container.innerHTML = `
        <div class="review-detail-card">
            <div class="review-detail-header">
                <span class="rating-badge ${ratingTypeClass[review.rating_type]}">
                    ${ratingTypeText[review.rating_type]}
                </span>
                <span class="review-stars">
                    ${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}
                </span>
                <span class="review-time">${new Date(review.created_at).toLocaleString('zh-CN')}</span>
            </div>
            
            ${review.content ? `<div class="review-detail-content"><p>${review.content}</p></div>` : ''}
            
            ${mediasHtml}
            
            ${additionalHtml}
            
            ${sellerReplyHtml}
        </div>
    `;
}

function previewReviewMedia(input) {
    const files = Array.from(input.files);
    const previewContainer = document.getElementById('review-media-preview');
    
    files.forEach((file, index) => {
        if (reviewMediaFiles.length >= 9) {
            showToast('最多只能上传9个文件');
            return;
        }
        
        const reader = new FileReader();
        reader.onload = function(e) {
            const isVideo = file.type.startsWith('video/');
            const fileIndex = reviewMediaFiles.length;
            reviewMediaFiles.push(file);
            
            const previewItem = document.createElement('div');
            previewItem.className = 'media-preview-item';
            previewItem.innerHTML = `
                ${isVideo ? 
                    `<video src="${e.target.result}" controls></video>` : 
                    `<img src="${e.target.result}" alt="预览">`
                }
                <button type="button" class="remove-media-btn" onclick="removeReviewMedia(${fileIndex}, this)">×</button>
            `;
            previewContainer.appendChild(previewItem);
        };
        reader.readAsDataURL(file);
    });
    
    input.value = '';
}

function removeReviewMedia(index, btn) {
    reviewMediaFiles.splice(index, 1);
    btn.parentElement.remove();
    
    const items = document.querySelectorAll('#review-media-preview .media-preview-item');
    items.forEach((item, i) => {
        const removeBtn = item.querySelector('.remove-media-btn');
        removeBtn.setAttribute('onclick', `removeReviewMedia(${i}, this)`);
    });
}

function previewAdditionalMedia(input) {
    const files = Array.from(input.files);
    const previewContainer = document.getElementById('additional-media-preview');
    
    files.forEach((file, index) => {
        if (additionalMediaFiles.length >= 9) {
            showToast('最多只能上传9个文件');
            return;
        }
        
        const reader = new FileReader();
        reader.onload = function(e) {
            const isVideo = file.type.startsWith('video/');
            const fileIndex = additionalMediaFiles.length;
            additionalMediaFiles.push(file);
            
            const previewItem = document.createElement('div');
            previewItem.className = 'media-preview-item';
            previewItem.innerHTML = `
                ${isVideo ? 
                    `<video src="${e.target.result}" controls></video>` : 
                    `<img src="${e.target.result}" alt="预览">`
                }
                <button type="button" class="remove-media-btn" onclick="removeAdditionalMedia(${fileIndex}, this)">×</button>
            `;
            previewContainer.appendChild(previewItem);
        };
        reader.readAsDataURL(file);
    });
    
    input.value = '';
}

function removeAdditionalMedia(index, btn) {
    additionalMediaFiles.splice(index, 1);
    btn.parentElement.remove();
    
    const items = document.querySelectorAll('#additional-media-preview .media-preview-item');
    items.forEach((item, i) => {
        const removeBtn = item.querySelector('.remove-media-btn');
        removeBtn.setAttribute('onclick', `removeAdditionalMedia(${i}, this)`);
    });
}

async function handleReviewSubmit(e) {
    e.preventDefault();
    
    const orderId = document.getElementById('review-order-id').value;
    const productId = document.getElementById('review-product-id').value;
    
    if (currentReviewRating === 0) {
        showError('review-error', '请选择商品评分');
        return;
    }
    
    const activeTypeBtn = document.querySelector('#review-rating-type .rating-type-btn.active');
    const ratingType = activeTypeBtn ? activeTypeBtn.dataset.type : 'good';
    
    const content = document.getElementById('review-content').value.trim();
    const isAnonymous = document.getElementById('review-anonymous').checked ? 1 : 0;
    
    const formData = new FormData();
    formData.append('order_id', orderId);
    formData.append('product_id', productId);
    formData.append('rating', currentReviewRating);
    formData.append('rating_type', ratingType);
    formData.append('content', content);
    formData.append('is_anonymous', isAnonymous);
    
    reviewMediaFiles.forEach((file, index) => {
        formData.append('medias', file);
    });
    
    try {
        const response = await fetch('/api/reviews', {
            method: 'POST',
            body: formData
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('review');
            showToast('评价提交成功！');
            loadOrders(currentOrderFilter);
        } else {
            showError('review-error', data.error || '提交失败，请重试');
        }
    } catch (error) {
        showError('review-error', '提交失败，请重试');
    }
}

async function handleAdditionalReviewSubmit(e) {
    e.preventDefault();
    
    const reviewId = document.getElementById('additional-review-id').value;
    const content = document.getElementById('additional-review-content').value.trim();
    
    if (!content) {
        showError('additional-review-error', '请输入追评内容');
        return;
    }
    
    const formData = new FormData();
    formData.append('content', content);
    
    if (currentServiceRating > 0) {
        formData.append('service_rating', currentServiceRating);
    }
    if (currentLogisticsRating > 0) {
        formData.append('logistics_rating', currentLogisticsRating);
    }
    
    additionalMediaFiles.forEach((file, index) => {
        formData.append('medias', file);
    });
    
    try {
        const response = await fetch(`/api/reviews/${reviewId}/additional`, {
            method: 'POST',
            body: formData
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('additional-review');
            showToast('追评提交成功！');
            loadOrders(currentOrderFilter);
        } else {
            showError('additional-review-error', data.error || '提交失败，请重试');
        }
    } catch (error) {
        showError('additional-review-error', '提交失败，请重试');
    }
}

let currentProductReviewFilter = 'all';
let currentProductReviewPage = 1;
const PRODUCT_REVIEW_LIMIT = 10;

async function loadProductReviews(productId, filter = 'all', page = 1) {
    currentProductReviewFilter = filter;
    currentProductReviewPage = page;
    
    let url = `/api/products/${productId}/reviews?page=${page}&limit=${PRODUCT_REVIEW_LIMIT}`;
    
    if (filter === 'has_media') {
        url += '&has_media=true';
    } else if (filter === 'good') {
        url += '&rating_type=good';
    } else if (filter === 'medium') {
        url += '&rating_type=medium';
    } else if (filter === 'poor') {
        url += '&rating_type=poor';
    } else if (filter === 'additional') {
        url += '&has_additional=true';
    }
    
    try {
        const response = await fetch(url);
        const data = await response.json();
        
        renderProductReviews(data.reviews);
        renderProductReviewPagination(data.total, data.page, data.limit);
    } catch (error) {
        console.error('Load product reviews error:', error);
    }
}

function renderProductReviews(reviews) {
    const container = document.getElementById('product-reviews-list');
    
    if (!reviews || reviews.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">💬</div>
                <p>暂无评价</p>
            </div>
        `;
        return;
    }
    
    const ratingTypeText = {
        'good': '好评',
        'medium': '中评',
        'poor': '差评'
    };
    
    const ratingTypeClass = {
        'good': 'rating-type-good',
        'medium': 'rating-type-medium',
        'poor': 'rating-type-poor'
    };
    
    container.innerHTML = reviews.map(review => {
        let mediasHtml = '';
        if (review.medias && review.medias.length > 0) {
            mediasHtml = `
                <div class="review-medias">
                    <div class="media-grid">
                        ${review.medias.map(media => {
                            const isVideo = media.media_type === 'video';
                            return `
                                <div class="media-item">
                                    ${isVideo ? 
                                        `<video src="${media.media_url}" controls></video>` : 
                                        `<img src="${media.media_url}" alt="评价图片">`
                                    }
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        }
        
        let additionalHtml = '';
        if (review.additional_review) {
            const ar = review.additional_review;
            let additionalMediasHtml = '';
            if (ar.medias && ar.medias.length > 0) {
                additionalMediasHtml = `
                    <div class="additional-medias">
                        <div class="media-grid">
                            ${ar.medias.map(media => {
                                const isVideo = media.media_type === 'video';
                                return `
                                    <div class="media-item">
                                        ${isVideo ? 
                                            `<video src="${media.media_url}" controls></video>` : 
                                            `<img src="${media.media_url}" alt="追评图片">`
                                        }
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;
            }
            
            additionalHtml = `
                <div class="additional-review-section">
                    <div class="additional-review-header">
                        <span class="additional-badge">追评</span>
                    </div>
                    <p class="additional-content">${ar.content || '无追评内容'}</p>
                    ${ar.service_rating ? `<p class="additional-rating">商家服务: ${ar.service_rating}星</p>` : ''}
                    ${ar.logistics_rating ? `<p class="additional-rating">物流速度: ${ar.logistics_rating}星</p>` : ''}
                    ${additionalMediasHtml}
                    <p class="review-time">追评时间: ${new Date(ar.created_at).toLocaleString('zh-CN')}</p>
                </div>
            `;
        }
        
        let sellerReplyHtml = '';
        if (review.seller_reply) {
            sellerReplyHtml = `
                <div class="seller-reply-section">
                    <div class="reply-header">
                        <span class="reply-badge">商家回复</span>
                    </div>
                    <p class="reply-content">${review.seller_reply.content}</p>
                    <p class="review-time">回复时间: ${new Date(review.seller_reply.created_at).toLocaleString('zh-CN')}</p>
                </div>
            `;
        }
        
        return `
            <div class="review-card">
                <div class="review-header">
                    <div class="review-user-info">
                        <div class="user-avatar">${review.is_anonymous ? '匿名用户' : (review.user_name ? review.user_name.charAt(0).toUpperCase() : 'U')}</div>
                        <div class="user-detail">
                            <span class="user-name">${review.is_anonymous ? '匿名用户' : (review.user_name || '用户')}</span>
                            <span class="review-time">${new Date(review.created_at).toLocaleString('zh-CN')}</span>
                        </div>
                    </div>
                    <div class="review-rating-info">
                        <span class="rating-badge ${ratingTypeClass[review.rating_type]}">
                            ${ratingTypeText[review.rating_type]}
                        </span>
                        <span class="review-stars">
                            ${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}
                        </span>
                    </div>
                </div>
                
                ${review.content ? `<div class="review-content"><p>${review.content}</p></div>` : ''}
                
                ${mediasHtml}
                
                ${additionalHtml}
                
                ${sellerReplyHtml}
            </div>
        `;
    }).join('');
}

function renderProductReviewPagination(total, currentPage, limit) {
    const container = document.getElementById('product-reviews-pagination');
    const totalPages = Math.ceil(total / limit);
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    let paginationHtml = '<div class="pagination">';
    
    if (currentPage > 1) {
        paginationHtml += `<button class="page-btn" onclick="loadProductReviews(currentProductId, '${currentProductReviewFilter}', ${currentPage - 1})">上一页</button>`;
    }
    
    for (let i = 1; i <= totalPages; i++) {
        if (i === currentPage) {
            paginationHtml += `<button class="page-btn active">${i}</button>`;
        } else {
            paginationHtml += `<button class="page-btn" onclick="loadProductReviews(currentProductId, '${currentProductReviewFilter}', ${i})">${i}</button>`;
        }
    }
    
    if (currentPage < totalPages) {
        paginationHtml += `<button class="page-btn" onclick="loadProductReviews(currentProductId, '${currentProductReviewFilter}', ${currentPage + 1})">下一页</button>`;
    }
    
    paginationHtml += '</div>';
    container.innerHTML = paginationHtml;
}

function filterProductReviews(filter) {
    const buttons = document.querySelectorAll('.review-filter-tabs .filter-tab');
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    loadProductReviews(currentProductId, filter, 1);
}

let currentSellerReviewFilter = 'all';
let currentSellerReviewPage = 1;
const SELLER_REVIEW_LIMIT = 10;

async function loadSellerReviews(filter = 'all', page = 1) {
    currentSellerReviewFilter = filter;
    currentSellerReviewPage = page;
    
    let url = `/api/seller/reviews?page=${page}&limit=${SELLER_REVIEW_LIMIT}`;
    
    if (filter === 'has_media') {
        url += '&has_media=true';
    } else if (filter === 'good') {
        url += '&rating_type=good';
    } else if (filter === 'medium') {
        url += '&rating_type=medium';
    } else if (filter === 'poor') {
        url += '&rating_type=poor';
    } else if (filter === 'has_reply') {
        url += '&has_reply=true';
    } else if (filter === 'no_reply') {
        url += '&has_reply=false';
    }
    
    try {
        const response = await fetch(url);
        const data = await response.json();
        
        renderSellerReviews(data.reviews);
        renderSellerReviewPagination(data.total, data.page, data.limit);
    } catch (error) {
        console.error('Load seller reviews error:', error);
    }
}

function renderSellerReviews(reviews) {
    const container = document.getElementById('seller-reviews-container');
    
    if (!reviews || reviews.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">💬</div>
                <p>暂无评价</p>
            </div>
        `;
        return;
    }
    
    const ratingTypeText = {
        'good': '好评',
        'medium': '中评',
        'poor': '差评'
    };
    
    const ratingTypeClass = {
        'good': 'rating-type-good',
        'medium': 'rating-type-medium',
        'poor': 'rating-type-poor'
    };
    
    container.innerHTML = reviews.map(review => {
        let mediasHtml = '';
        if (review.medias && review.medias.length > 0) {
            mediasHtml = `
                <div class="review-medias">
                    <div class="media-grid">
                        ${review.medias.map(media => {
                            const isVideo = media.media_type === 'video';
                            return `
                                <div class="media-item">
                                    ${isVideo ? 
                                        `<video src="${media.media_url}" controls></video>` : 
                                        `<img src="${media.media_url}" alt="评价图片">`
                                    }
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        }
        
        let additionalHtml = '';
        if (review.additional_review) {
            const ar = review.additional_review;
            additionalHtml = `
                <div class="additional-review-section">
                    <div class="additional-review-header">
                        <span class="additional-badge">追评</span>
                    </div>
                    <p class="additional-content">${ar.content || '无追评内容'}</p>
                    ${ar.service_rating ? `<p class="additional-rating">商家服务: ${ar.service_rating}星</p>` : ''}
                    ${ar.logistics_rating ? `<p class="additional-rating">物流速度: ${ar.logistics_rating}星</p>` : ''}
                    <p class="review-time">追评时间: ${new Date(ar.created_at).toLocaleString('zh-CN')}</p>
                </div>
            `;
        }
        
        let sellerReplyHtml = '';
        let replyActionHtml = '';
        if (review.seller_reply) {
            sellerReplyHtml = `
                <div class="seller-reply-section">
                    <div class="reply-header">
                        <span class="reply-badge">已回复</span>
                    </div>
                    <p class="reply-content">${review.seller_reply.content}</p>
                    <p class="review-time">回复时间: ${new Date(review.seller_reply.created_at).toLocaleString('zh-CN')}</p>
                </div>
            `;
        } else {
            replyActionHtml = `
                <div class="review-actions">
                    <button class="btn btn-primary btn-small" onclick="openSellerReplyModal(${review.id})">回复评价</button>
                </div>
            `;
        }
        
        return `
            <div class="review-card">
                <div class="review-header">
                    <div class="review-user-info">
                        <div class="user-avatar">${review.is_anonymous ? '匿名' : (review.user_name ? review.user_name.charAt(0).toUpperCase() : 'U')}</div>
                        <div class="user-detail">
                            <span class="user-name">${review.is_anonymous ? '匿名用户' : (review.user_name || '用户')}</span>
                            <span class="review-time">${new Date(review.created_at).toLocaleString('zh-CN')}</span>
                        </div>
                    </div>
                    <div class="review-rating-info">
                        <span class="rating-badge ${ratingTypeClass[review.rating_type]}">
                            ${ratingTypeText[review.rating_type]}
                        </span>
                        <span class="review-stars">
                            ${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}
                        </span>
                    </div>
                </div>
                
                <div class="review-product-info">
                    <span class="product-name">商品: ${review.product_name || '未知商品'}</span>
                    <span class="order-id">订单号: #${review.order_id}</span>
                </div>
                
                ${review.content ? `<div class="review-content"><p>${review.content}</p></div>` : ''}
                
                ${mediasHtml}
                
                ${additionalHtml}
                
                ${sellerReplyHtml}
                
                ${replyActionHtml}
            </div>
        `;
    }).join('');
}

function renderSellerReviewPagination(total, currentPage, limit) {
    const container = document.getElementById('seller-reviews-pagination');
    const totalPages = Math.ceil(total / limit);
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    let paginationHtml = '<div class="pagination">';
    
    if (currentPage > 1) {
        paginationHtml += `<button class="page-btn" onclick="loadSellerReviews('${currentSellerReviewFilter}', ${currentPage - 1})">上一页</button>`;
    }
    
    for (let i = 1; i <= totalPages; i++) {
        if (i === currentPage) {
            paginationHtml += `<button class="page-btn active">${i}</button>`;
        } else {
            paginationHtml += `<button class="page-btn" onclick="loadSellerReviews('${currentSellerReviewFilter}', ${i})">${i}</button>`;
        }
    }
    
    if (currentPage < totalPages) {
        paginationHtml += `<button class="page-btn" onclick="loadSellerReviews('${currentSellerReviewFilter}', ${currentPage + 1})">下一页</button>`;
    }
    
    paginationHtml += '</div>';
    container.innerHTML = paginationHtml;
}

function filterSellerReviews(filter) {
    const buttons = document.querySelectorAll('#seller-reviews-section .filter-tab');
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    loadSellerReviews(filter, 1);
}

function openSellerReplyModal(reviewId) {
    document.getElementById('seller-reply-review-id').value = reviewId;
    document.getElementById('seller-reply-content').value = '';
    document.getElementById('seller-reply-error').style.display = 'none';
    
    showModal('seller-reply');
}

async function handleSellerReply(e) {
    e.preventDefault();
    
    const reviewId = document.getElementById('seller-reply-review-id').value;
    const content = document.getElementById('seller-reply-content').value.trim();
    
    if (!content) {
        showError('seller-reply-error', '请输入回复内容');
        return;
    }
    
    try {
        const response = await fetch(`/api/seller/reviews/${reviewId}/reply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('seller-reply');
            showToast('回复成功！');
            loadSellerReviews(currentSellerReviewFilter, currentSellerReviewPage);
        } else {
            showError('seller-reply-error', data.error || '回复失败，请重试');
        }
    } catch (error) {
        showError('seller-reply-error', '回复失败，请重试');
    }
}

let currentCheckoutAddress = null;
let currentCartCheckoutAddress = null;
let currentEditingAddressId = null;
let isAddressModalFromCheckout = false;
let isAddressModalFromCartCheckout = false;

async function loadProvinces(selectId) {
    try {
        const response = await fetch('/api/region/provinces');
        const provinces = await response.json();
        
        const select = document.getElementById(selectId);
        select.innerHTML = '<option value="">请选择省份</option>';
        
        provinces.forEach(province => {
            const option = document.createElement('option');
            option.value = province.name;
            option.textContent = province.name;
            select.appendChild(option);
        });
    } catch (error) {
        console.error('Load provinces error:', error);
    }
}

async function loadCities(province, citySelectId, districtSelectId) {
    try {
        const response = await fetch(`/api/region/cities?province=${encodeURIComponent(province)}`);
        const cities = await response.json();
        
        const citySelect = document.getElementById(citySelectId);
        const districtSelect = document.getElementById(districtSelectId);
        
        citySelect.innerHTML = '<option value="">请选择城市</option>';
        districtSelect.innerHTML = '<option value="">请选择区县</option>';
        
        cities.forEach(city => {
            const option = document.createElement('option');
            option.value = city.name;
            option.textContent = city.name;
            citySelect.appendChild(option);
        });
    } catch (error) {
        console.error('Load cities error:', error);
    }
}

async function loadDistricts(province, city, districtSelectId) {
    try {
        const response = await fetch(`/api/region/districts?province=${encodeURIComponent(province)}&city=${encodeURIComponent(city)}`);
        const districts = await response.json();
        
        const districtSelect = document.getElementById(districtSelectId);
        districtSelect.innerHTML = '<option value="">请选择区县</option>';
        
        districts.forEach(district => {
            const option = document.createElement('option');
            option.value = district.name;
            option.textContent = district.name;
            districtSelect.appendChild(option);
        });
    } catch (error) {
        console.error('Load districts error:', error);
    }
}

function onProvinceChange() {
    const province = document.getElementById('address-province').value;
    if (province) {
        loadCities(province, 'address-city', 'address-district');
    } else {
        document.getElementById('address-city').innerHTML = '<option value="">请选择城市</option>';
        document.getElementById('address-district').innerHTML = '<option value="">请选择区县</option>';
    }
}

function onCityChange() {
    const province = document.getElementById('address-province').value;
    const city = document.getElementById('address-city').value;
    if (province && city) {
        loadDistricts(province, city, 'address-district');
    } else {
        document.getElementById('address-district').innerHTML = '<option value="">请选择区县</option>';
    }
}

function onOrderProvinceChange() {
    const province = document.getElementById('order-address-province').value;
    if (province) {
        loadCities(province, 'order-address-city', 'order-address-district');
    } else {
        document.getElementById('order-address-city').innerHTML = '<option value="">请选择城市</option>';
        document.getElementById('order-address-district').innerHTML = '<option value="">请选择区县</option>';
    }
}

function onOrderCityChange() {
    const province = document.getElementById('order-address-province').value;
    const city = document.getElementById('order-address-city').value;
    if (province && city) {
        loadDistricts(province, city, 'order-address-district');
    } else {
        document.getElementById('order-address-district').innerHTML = '<option value="">请选择区县</option>';
    }
}

async function loadAddresses() {
    try {
        const response = await fetch('/api/addresses');
        const addresses = await response.json();
        
        const container = document.getElementById('addresses-container');
        const emptyState = document.getElementById('addresses-empty');
        
        if (addresses.length === 0) {
            container.style.display = 'none';
            emptyState.style.display = 'block';
        } else {
            container.style.display = 'block';
            emptyState.style.display = 'none';
            renderAddresses(addresses);
        }
    } catch (error) {
        console.error('Load addresses error:', error);
        showToast('加载地址列表失败');
    }
}

function renderAddresses(addresses) {
    const container = document.getElementById('addresses-container');
    
    container.innerHTML = addresses.map(address => `
        <div class="address-card ${address.is_default ? 'default-address' : ''}" data-id="${address.id}">
            <div class="address-header">
                <span class="address-name">${address.name}</span>
                <span class="address-phone">${address.phone}</span>
                ${address.is_default ? '<span class="default-badge">默认地址</span>' : ''}
            </div>
            <div class="address-detail">
                ${address.province} ${address.city} ${address.district} ${address.detail_address}
            </div>
            <div class="address-actions">
                ${!address.is_default ? `
                    <button class="btn btn-secondary btn-small" onclick="setDefaultAddress(${address.id})">设为默认</button>
                ` : ''}
                <button class="btn btn-secondary btn-small" onclick="editAddress(${address.id})">编辑</button>
                <button class="btn btn-danger btn-small" onclick="deleteAddress(${address.id})">删除</button>
            </div>
        </div>
    `).join('');
}

function openAddressModal() {
    currentEditingAddressId = null;
    isAddressModalFromCheckout = false;
    isAddressModalFromCartCheckout = false;
    
    document.getElementById('address-modal-title').textContent = '新增收货地址';
    document.getElementById('edit-address-id').value = '';
    document.getElementById('address-name').value = '';
    document.getElementById('address-phone').value = '';
    document.getElementById('address-default').checked = false;
    document.getElementById('address-error').style.display = 'none';
    
    loadProvinces('address-province');
    document.getElementById('address-city').innerHTML = '<option value="">请选择城市</option>';
    document.getElementById('address-district').innerHTML = '<option value="">请选择区县</option>';
    
    showModal('address');
}

function openAddressModalFromCheckout() {
    isAddressModalFromCheckout = true;
    openAddressModal();
}

function openAddressModalFromCartCheckout() {
    isAddressModalFromCartCheckout = true;
    openAddressModal();
}

async function editAddress(addressId) {
    currentEditingAddressId = addressId;
    isAddressModalFromCheckout = false;
    isAddressModalFromCartCheckout = false;
    
    try {
        const response = await fetch(`/api/addresses/${addressId}`);
        const address = await response.json();
        
        if (!response.ok) {
            showToast(address.error || '加载地址失败');
            return;
        }
        
        document.getElementById('address-modal-title').textContent = '编辑收货地址';
        document.getElementById('edit-address-id').value = addressId;
        document.getElementById('address-name').value = address.name;
        document.getElementById('address-phone').value = address.phone;
        document.getElementById('address-detail').value = address.detail_address;
        document.getElementById('address-default').checked = address.is_default === 1;
        document.getElementById('address-error').style.display = 'none';
        
        await loadProvinces('address-province');
        
        document.getElementById('address-province').value = address.province;
        await loadCities(address.province, 'address-city', 'address-district');
        
        document.getElementById('address-city').value = address.city;
        await loadDistricts(address.province, address.city, 'address-district');
        
        document.getElementById('address-district').value = address.district;
        
        showModal('address');
    } catch (error) {
        console.error('Edit address error:', error);
        showToast('加载地址失败');
    }
}

async function saveAddress(e) {
    e.preventDefault();
    
    const name = document.getElementById('address-name').value.trim();
    const phone = document.getElementById('address-phone').value.trim();
    const province = document.getElementById('address-province').value;
    const city = document.getElementById('address-city').value;
    const district = document.getElementById('address-district').value;
    const detail_address = document.getElementById('address-detail').value.trim();
    const is_default = document.getElementById('address-default').checked ? 1 : 0;
    
    if (!name) {
        showError('address-error', '请输入收货人姓名');
        return;
    }
    
    if (!phone || !/^1[3-9]\d{9}$/.test(phone)) {
        showError('address-error', '请输入正确的手机号码');
        return;
    }
    
    if (!province || !city || !district) {
        showError('address-error', '请选择完整的地区信息');
        return;
    }
    
    if (!detail_address) {
        showError('address-error', '请输入详细地址');
        return;
    }
    
    const addressData = {
        name,
        phone,
        province,
        city,
        district,
        detail_address,
        is_default
    };
    
    try {
        let response;
        if (currentEditingAddressId) {
            response = await fetch(`/api/addresses/${currentEditingAddressId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(addressData)
            });
        } else {
            response = await fetch('/api/addresses', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(addressData)
            });
        }
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('address');
            
            if (isAddressModalFromCheckout) {
                loadCheckoutAddresses();
            } else if (isAddressModalFromCartCheckout) {
                loadCartCheckoutAddresses();
            } else {
                loadAddresses();
            }
            
            showToast(currentEditingAddressId ? '地址更新成功' : '地址添加成功');
        } else {
            showError('address-error', data.error);
        }
    } catch (error) {
        console.error('Save address error:', error);
        showError('address-error', '保存失败，请重试');
    }
}

async function setDefaultAddress(addressId) {
    try {
        const response = await fetch(`/api/addresses/${addressId}/default`, {
            method: 'PUT'
        });
        
        const data = await response.json();
        
        if (response.ok) {
            loadAddresses();
            showToast('已设为默认地址');
        } else {
            showToast(data.error || '设置失败');
        }
    } catch (error) {
        console.error('Set default address error:', error);
        showToast('设置失败，请重试');
    }
}

async function deleteAddress(addressId) {
    if (!confirm('确定要删除这个地址吗？')) return;
    
    try {
        const response = await fetch(`/api/addresses/${addressId}`, {
            method: 'DELETE'
        });
        
        const data = await response.json();
        
        if (response.ok) {
            loadAddresses();
            showToast('地址已删除');
        } else {
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        console.error('Delete address error:', error);
        showToast('删除失败，请重试');
    }
}

async function calculateShippingFee(province) {
    try {
        const response = await fetch(`/api/shipping-fee?province=${encodeURIComponent(province)}`);
        const data = await response.json();
        
        if (response.ok) {
            return data.shipping_fee;
        }
        return 5;
    } catch (error) {
        console.error('Calculate shipping fee error:', error);
        return 5;
    }
}

async function loadCheckoutAddresses() {
    try {
        const response = await fetch('/api/addresses');
        const addresses = await response.json();
        
        const container = document.getElementById('checkout-address-list');
        const noAddress = document.getElementById('checkout-no-address');
        
        if (addresses.length === 0) {
            container.innerHTML = '';
            noAddress.style.display = 'block';
            currentCheckoutAddress = null;
            updateCheckoutShippingFee(null);
        } else {
            noAddress.style.display = 'none';
            
            container.innerHTML = addresses.map((address, index) => {
                const isSelected = (index === 0 && currentCheckoutAddress === null) || 
                                   (currentCheckoutAddress && currentCheckoutAddress.id === address.id);
                
                if (isSelected) {
                    currentCheckoutAddress = address;
                    updateCheckoutShippingFee(address.province);
                }
                
                return `
                    <div class="address-option ${isSelected ? 'selected' : ''}" 
                         onclick="selectCheckoutAddress(${JSON.stringify(address).replace(/"/g, '&quot;')})">
                        <div class="address-radio"></div>
                        <div class="address-info">
                            <div class="address-header">
                                <span class="address-name">${address.name}</span>
                                <span class="address-phone">${address.phone}</span>
                                ${address.is_default ? '<span class="default-badge">默认</span>' : ''}
                            </div>
                            <div class="address-detail">
                                ${address.province} ${address.city} ${address.district} ${address.detail_address}
                            </div>
                        </div>
                    </div>
                `;
            }).join('');
        }
    } catch (error) {
        console.error('Load checkout addresses error:', error);
    }
}

function selectCheckoutAddress(addressData) {
    currentCheckoutAddress = addressData;
    
    document.querySelectorAll('#checkout-address-list .address-option').forEach((el, index) => {
        el.classList.remove('selected');
    });
    
    event.currentTarget.classList.add('selected');
    updateCheckoutShippingFee(addressData.province);
}

async function updateCheckoutShippingFee(province) {
    let shippingFee = 0;
    if (province) {
        shippingFee = await calculateShippingFee(province);
    }
    
    document.getElementById('checkout-shipping-fee').textContent = `¥${shippingFee.toFixed(2)}`;
    
    const productTotal = pendingOrder ? pendingOrder.total_price : 0;
    const finalTotal = productTotal + shippingFee;
    
    document.getElementById('checkout-final-total').textContent = finalTotal.toFixed(2);
    updateCheckoutButtonStatus(finalTotal);
}

function updateCheckoutButtonStatus(finalTotal) {
    const balanceRow = document.getElementById('balance-row');
    const payBtn = document.getElementById('pay-btn');
    const rechargeBtn = document.getElementById('recharge-btn');
    
    const hasAddress = currentCheckoutAddress !== null;
    
    if (!hasAddress) {
        payBtn.disabled = true;
        payBtn.style.opacity = '0.5';
        return;
    }
    
    payBtn.disabled = false;
    payBtn.style.opacity = '1';
    
    if (currentUser && currentUser.balance >= finalTotal) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = finalTotal - (currentUser ? currentUser.balance : 0);
        document.getElementById('checkout-diff').textContent = diff.toFixed(2);
        balanceRow.style.display = 'flex';
        payBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
    }
}

async function loadCartCheckoutAddresses() {
    try {
        const response = await fetch('/api/addresses');
        const addresses = await response.json();
        
        const container = document.getElementById('cart-checkout-address-list');
        const noAddress = document.getElementById('cart-checkout-no-address');
        
        if (addresses.length === 0) {
            container.innerHTML = '';
            noAddress.style.display = 'block';
            currentCartCheckoutAddress = null;
            updateCartCheckoutShippingFee(null);
        } else {
            noAddress.style.display = 'none';
            
            container.innerHTML = addresses.map((address, index) => {
                const isSelected = (index === 0 && currentCartCheckoutAddress === null) || 
                                   (currentCartCheckoutAddress && currentCartCheckoutAddress.id === address.id);
                
                if (isSelected) {
                    currentCartCheckoutAddress = address;
                    updateCartCheckoutShippingFee(address.province);
                }
                
                return `
                    <div class="address-option ${isSelected ? 'selected' : ''}" 
                         onclick="selectCartCheckoutAddress(${JSON.stringify(address).replace(/"/g, '&quot;')})">
                        <div class="address-radio"></div>
                        <div class="address-info">
                            <div class="address-header">
                                <span class="address-name">${address.name}</span>
                                <span class="address-phone">${address.phone}</span>
                                ${address.is_default ? '<span class="default-badge">默认</span>' : ''}
                            </div>
                            <div class="address-detail">
                                ${address.province} ${address.city} ${address.district} ${address.detail_address}
                            </div>
                        </div>
                    </div>
                `;
            }).join('');
        }
    } catch (error) {
        console.error('Load cart checkout addresses error:', error);
    }
}

function selectCartCheckoutAddress(addressData) {
    currentCartCheckoutAddress = addressData;
    
    document.querySelectorAll('#cart-checkout-address-list .address-option').forEach((el, index) => {
        el.classList.remove('selected');
    });
    
    event.currentTarget.classList.add('selected');
    updateCartCheckoutShippingFee(addressData.province);
}

async function updateCartCheckoutShippingFee(province) {
    let shippingFee = 0;
    if (province) {
        shippingFee = await calculateShippingFee(province);
    }
    
    document.getElementById('cart-checkout-shipping-fee').textContent = `¥${shippingFee.toFixed(2)}`;
    
    const productTotal = pendingCartCheckout ? pendingCartCheckout.totalPrice : 0;
    const finalTotal = productTotal + shippingFee;
    
    document.getElementById('cart-checkout-final-total').textContent = finalTotal.toFixed(2);
    updateCartCheckoutButtonStatus(finalTotal);
}

function updateCartCheckoutButtonStatus(finalTotal) {
    const balanceRow = document.getElementById('cart-balance-row');
    const payBtn = document.getElementById('cart-pay-btn');
    const rechargeBtn = document.getElementById('cart-recharge-btn');
    
    const hasAddress = currentCartCheckoutAddress !== null;
    
    if (!hasAddress) {
        payBtn.disabled = true;
        payBtn.style.opacity = '0.5';
        return;
    }
    
    payBtn.disabled = false;
    payBtn.style.opacity = '1';
    
    if (currentUser && currentUser.balance >= finalTotal) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = finalTotal - (currentUser ? currentUser.balance : 0);
        document.getElementById('cart-checkout-diff').textContent = diff.toFixed(2);
        balanceRow.style.display = 'flex';
        payBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
    }
}

function showCartCheckoutModal() {
    currentCartCheckoutAddress = null;
    loadCartCheckoutAddresses();
}

async function openOrderAddressModal(orderId, order) {
    document.getElementById('edit-order-id').value = orderId;
    document.getElementById('order-address-error').style.display = 'none';
    
    if (order.address_name) {
        document.getElementById('current-order-address').innerHTML = `
            <div><strong>${order.address_name}</strong> ${order.address_phone}</div>
            <div>${order.address_province || ''} ${order.address_city || ''} ${order.address_district || ''} ${order.address_detail || ''}</div>
        `;
    } else {
        document.getElementById('current-order-address').innerHTML = '<span style="color: #999;">暂无地址</span>';
    }
    
    document.getElementById('order-address-name').value = '';
    document.getElementById('order-address-phone').value = '';
    document.getElementById('order-address-detail').value = '';
    
    await loadProvinces('order-address-province');
    document.getElementById('order-address-city').innerHTML = '<option value="">请选择城市</option>';
    document.getElementById('order-address-district').innerHTML = '<option value="">请选择区县</option>';
    
    loadExistingAddressesForOrder();
    
    showModal('order-address');
}

async function loadExistingAddressesForOrder() {
    try {
        const response = await fetch('/api/addresses');
        const addresses = await response.json();
        
        const container = document.getElementById('existing-addresses-list');
        
        if (addresses.length === 0) {
            container.innerHTML = '<p style="color: #999; font-size: 13px;">暂无已保存的地址</p>';
        } else {
            container.innerHTML = addresses.map(address => `
                <div class="address-option" onclick="selectExistingAddressForOrder(${JSON.stringify(address).replace(/"/g, '&quot;')})">
                    <div class="address-radio"></div>
                    <div class="address-info">
                        <div class="address-header">
                            <span class="address-name">${address.name}</span>
                            <span class="address-phone">${address.phone}</span>
                            ${address.is_default ? '<span class="default-badge">默认</span>' : ''}
                        </div>
                        <div class="address-detail">
                            ${address.province} ${address.city} ${address.district} ${address.detail_address}
                        </div>
                    </div>
                </div>
            `).join('');
        }
    } catch (error) {
        console.error('Load existing addresses error:', error);
    }
}

async function selectExistingAddressForOrder(address) {
    document.querySelectorAll('#existing-addresses-list .address-option').forEach(el => {
        el.classList.remove('selected');
    });
    
    event.currentTarget.classList.add('selected');
    
    document.getElementById('order-address-name').value = address.name;
    document.getElementById('order-address-phone').value = address.phone;
    document.getElementById('order-address-detail').value = address.detail_address;
    
    document.getElementById('order-address-province').value = address.province;
    await loadCities(address.province, 'order-address-city', 'order-address-district');
    
    document.getElementById('order-address-city').value = address.city;
    await loadDistricts(address.province, address.city, 'order-address-district');
    
    document.getElementById('order-address-district').value = address.district;
}

async function handleOrderAddressSubmit(e) {
    e.preventDefault();
    
    const orderId = document.getElementById('edit-order-id').value;
    const name = document.getElementById('order-address-name').value.trim();
    const phone = document.getElementById('order-address-phone').value.trim();
    const province = document.getElementById('order-address-province').value;
    const city = document.getElementById('order-address-city').value;
    const district = document.getElementById('order-address-district').value;
    const detail_address = document.getElementById('order-address-detail').value.trim();
    
    if (!name || !phone || !province || !city || !district || !detail_address) {
        showError('order-address-error', '请填写完整的地址信息');
        return;
    }
    
    if (!/^1[3-9]\d{9}$/.test(phone)) {
        showError('order-address-error', '请输入正确的手机号码');
        return;
    }
    
    try {
        const response = await fetch(`/api/orders/${orderId}/address`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name,
                phone,
                province,
                city,
                district,
                detail_address
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('order-address');
            loadOrders(currentOrderFilter);
            showToast('订单地址已更新');
        } else {
            showError('order-address-error', data.error);
        }
    } catch (error) {
        console.error('Update order address error:', error);
        showError('order-address-error', '更新失败，请重试');
    }
}

async function loadSellerNotifications() {
    try {
        const response = await fetch('/api/seller/notifications');
        const data = await response.json();
        
        const container = document.getElementById('seller-notifications-container');
        
        if (!data.notifications || data.notifications.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <div class="icon">🔔</div>
                    <p>暂无通知</p>
                </div>
            `;
            return;
        }
        
        container.innerHTML = data.notifications.map(notification => `
            <div class="notification-card ${notification.is_read === 0 ? 'unread' : ''}" 
                 data-id="${notification.id}"
                 onclick="markNotificationRead(${notification.id})">
                <div class="notification-header">
                    <span class="notification-type">${notification.type === 'address_change' ? '地址变更' : '系统通知'}</span>
                    <span class="notification-time">${new Date(notification.created_at).toLocaleString('zh-CN')}</span>
                </div>
                <h4 class="notification-title">${notification.title}</h4>
                <p class="notification-content">${notification.content || ''}</p>
                ${notification.order_id ? `
                    <div class="notification-order">
                        <img src="${notification.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><rect fill=%22%23f0f0f0%22 width=%2240%22 height=%2240%22/></svg>'}" 
                             alt="${notification.product_name || ''}" 
                             class="notification-order-image">
                        <div class="notification-order-info">
                            <span class="product-name">${notification.product_name || ''}</span>
                            <span class="order-id">订单号: #${notification.order_id}</span>
                        </div>
                    </div>
                ` : ''}
            </div>
        `).join('');
        
        loadSellerNotificationBadge();
    } catch (error) {
        console.error('Load seller notifications error:', error);
    }
}

async function loadSellerNotificationBadge() {
    try {
        const response = await fetch('/api/seller/notifications/unread-count');
        const data = await response.json();
        
        const badge = document.getElementById('seller-notification-badge');
        
        if (data.unread_count > 0) {
            badge.textContent = data.unread_count;
            badge.style.display = 'inline-block';
        } else {
            badge.style.display = 'none';
        }
    } catch (error) {
        console.error('Load notification badge error:', error);
    }
}

async function markNotificationRead(notificationId) {
    try {
        const response = await fetch(`/api/seller/notifications/${notificationId}/read`, {
            method: 'PUT'
        });
        
        if (response.ok) {
            const notificationEl = document.querySelector(`.notification-card[data-id="${notificationId}"]`);
            if (notificationEl) {
                notificationEl.classList.remove('unread');
            }
            loadSellerNotificationBadge();
        }
    } catch (error) {
        console.error('Mark notification read error:', error);
    }
}

async function markAllNotificationsRead() {
    try {
        const response = await fetch('/api/seller/notifications/read-all', {
            method: 'PUT'
        });
        
        if (response.ok) {
            document.querySelectorAll('.notification-card').forEach(el => {
                el.classList.remove('unread');
            });
            loadSellerNotificationBadge();
            showToast('已全部标记为已读');
        }
    } catch (error) {
        console.error('Mark all read error:', error);
        showToast('操作失败，请重试');
    }
}

function setupAddressEventListeners() {
    const addressForm = document.getElementById('address-form');
    if (addressForm) {
        addressForm.addEventListener('submit', saveAddress);
    }
    
    const orderAddressForm = document.getElementById('order-address-form');
    if (orderAddressForm) {
        orderAddressForm.addEventListener('submit', handleOrderAddressSubmit);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    setupAddressEventListeners();
});

