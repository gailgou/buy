let currentUser = null;
let currentProduct = null;
let pendingOrder = null;
let cartData = { inStock: [], outOfStock: [], total: 0 };
let selectedInStockItems = new Set();
let selectedOutOfStockItems = new Set();
let pendingCartCheckout = { itemIds: [], totalPrice: 0, details: [] };
let currentCartTab = 'inStock';
let currentPromotionFilter = 'all';
let currentAdminTab = 'products';

document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    loadProducts();
    loadCart();
    loadActivePromotions();
    setupEventListeners();
});

function setupEventListeners() {
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('recharge-form').addEventListener('submit', handleRecharge);
    document.getElementById('add-product-form').addEventListener('submit', handleAddProduct);
    
    const promotionForm = document.getElementById('add-promotion-form');
    if (promotionForm) {
        promotionForm.addEventListener('submit', handleAddPromotion);
    }
    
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
    currentAdminTab = tab;
    
    document.getElementById('admin-products-section').style.display = tab === 'products' ? 'block' : 'none';
    document.getElementById('admin-orders-section').style.display = tab === 'orders' ? 'block' : 'none';
    document.getElementById('admin-promotions-section').style.display = tab === 'promotions' ? 'block' : 'none';
    
    if (tab === 'orders') {
        loadAdminOrders();
    } else if (tab === 'promotions') {
        loadAdminPromotions();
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
        
        let promotionDisplay = '';
        if (order.promotion_applied && order.discount_amount > 0) {
            promotionDisplay = `
                <p style="color: #e74c3c; font-size: 13px;">
                    原价: ¥${order.original_total.toFixed(2)} | 优惠: -¥${order.discount_amount.toFixed(2)}
                </p>
            `;
        }
        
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
                    ${promotionDisplay}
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
    
    try {
        const response = await fetch(`/api/orders/${orderId}/approve-refund`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('refund-review');
            loadAdminOrders(currentAdminOrderFilter);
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
    
    try {
        const response = await fetch(`/api/orders/${orderId}/reject-refund`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reject_reason: rejectReason })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('refund-review');
            loadAdminOrders(currentAdminOrderFilter);
            showToast('已拒绝退款申请');
        } else {
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        showToast('操作失败，请重试');
    }
}

async function loadActivePromotions() {
    try {
        const response = await fetch('/api/promotions/active');
        if (response.ok) {
            const promotions = await response.json();
            renderActivePromotions(promotions);
        }
    } catch (error) {
        console.error('Load active promotions error:', error);
    }
}

function renderActivePromotions(promotions) {
    const banner = document.getElementById('active-promotions-banner');
    const list = document.getElementById('active-promotions-list');
    
    if (!promotions || promotions.length === 0) {
        banner.style.display = 'none';
        return;
    }
    
    banner.style.display = 'block';
    list.innerHTML = promotions.map(p => `
        <div class="promotion-tag">
            <span class="promotion-name">${p.name}</span>
            <span class="promotion-rule">满${p.min_amount.toFixed(0)}减${p.discount_amount.toFixed(0)}</span>
            ${p.is_stackable ? '<span class="promotion-stackable">可叠加</span>' : ''}
        </div>
    `).join('');
}

async function loadAdminPromotions(filterType = null, filterValue = null) {
    try {
        let url = '/api/promotions';
        let params = [];
        
        if (filterType === 'status') {
            if (filterValue === 'active') {
                params.push('status=1');
            } else if (filterValue === 'inactive') {
                params.push('status=0');
            }
        } else if (filterType === 'time') {
            if (filterValue === 'not_started') {
                params.push('time_filter=not_started');
            } else if (filterValue === 'active') {
                params.push('time_filter=active');
            } else if (filterValue === 'expired') {
                params.push('time_filter=expired');
            }
        }
        
        if (params.length > 0) {
            url += '?' + params.join('&');
        }
        
        const response = await fetch(url);
        const promotions = await response.json();
        renderAdminPromotions(promotions);
    } catch (error) {
        console.error('Load admin promotions error:', error);
    }
}

function renderAdminPromotions(promotions) {
    const container = document.getElementById('admin-promotions-container');
    
    if (!promotions || promotions.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎉</div>
                <p>暂无满减活动</p>
                <button class="btn btn-primary" onclick="showModal('add-promotion')">新建活动</button>
            </div>
        `;
        return;
    }
    
    container.innerHTML = promotions.map(p => {
        const isActive = p.status === 1;
        const now = new Date();
        const startTime = new Date(p.start_time);
        const endTime = new Date(p.end_time);
        
        let statusText = isActive ? '已启用' : '已禁用';
        let statusClass = isActive ? 'status-paid' : 'status-unpaid';
        
        if (isActive) {
            if (now < startTime) {
                statusText = '未开始';
                statusClass = 'status-unpaid';
            } else if (now > endTime) {
                statusText = '已过期';
                statusClass = 'status-refunded';
            }
        }
        
        return `
        <div class="order-card admin-order-card">
            <div class="order-card-header">
                <span class="order-status ${statusClass}">${statusText}</span>
                <span class="order-time">有效期: ${new Date(p.start_time).toLocaleString('zh-CN')} 至 ${new Date(p.end_time).toLocaleString('zh-CN')}</span>
            </div>
            <div class="order-card-body">
                <div class="order-info">
                    <h4>${p.name}</h4>
                    <p>${p.description || '暂无描述'}</p>
                    <p>满减规则: 满 ¥${p.min_amount.toFixed(2)} 减 ¥${p.discount_amount.toFixed(2)}</p>
                    ${p.max_discount > 0 ? `<p>最高减免: ¥${p.max_discount.toFixed(2)}</p>` : ''}
                    <p>${p.is_stackable ? '支持多次叠加' : '仅享受一次最优优惠'}</p>
                </div>
            </div>
            <div class="order-card-footer">
                <div class="order-actions">
                    <button class="btn btn-secondary" onclick="editPromotion(${p.id})">编辑</button>
                    <button class="btn btn-danger" onclick="deletePromotion(${p.id})">删除</button>
                </div>
            </div>
        </div>
    `}).join('');
}

function filterPromotions(filterType, filterValue) {
    const container = document.getElementById('admin-promotions-section');
    const buttons = container.querySelectorAll('.filter-btn');
    
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    if (filterType === 'all') {
        loadAdminPromotions();
    } else if (filterType === 'status' || filterType === 'time') {
        loadAdminPromotions(filterType, filterValue);
    }
}

function clearPromotionForm() {
    document.getElementById('edit-promotion-id').value = '';
    document.getElementById('promotion-name').value = '';
    document.getElementById('promotion-description').value = '';
    document.getElementById('promotion-min-amount').value = '';
    document.getElementById('promotion-discount-amount').value = '';
    document.getElementById('promotion-max-discount').value = '0';
    document.getElementById('promotion-is-stackable').value = '1';
    document.getElementById('promotion-status').value = '1';
    document.getElementById('add-promotion-title').textContent = '新建满减活动';
    
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    
    document.getElementById('promotion-start-time').value = formatDateTimeLocal(tomorrow);
    document.getElementById('promotion-end-time').value = formatDateTimeLocal(nextWeek);
}

function formatDateTimeLocal(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
}

async function editPromotion(promotionId) {
    try {
        const response = await fetch(`/api/promotions/${promotionId}`);
        if (response.ok) {
            const promotion = await response.json();
            
            document.getElementById('edit-promotion-id').value = promotion.id;
            document.getElementById('promotion-name').value = promotion.name;
            document.getElementById('promotion-description').value = promotion.description || '';
            document.getElementById('promotion-min-amount').value = promotion.min_amount;
            document.getElementById('promotion-discount-amount').value = promotion.discount_amount;
            document.getElementById('promotion-max-discount').value = promotion.max_discount || 0;
            document.getElementById('promotion-is-stackable').value = promotion.is_stackable;
            document.getElementById('promotion-status').value = promotion.status;
            
            if (promotion.start_time) {
                const startDate = new Date(promotion.start_time);
                document.getElementById('promotion-start-time').value = formatDateTimeLocal(startDate);
            }
            if (promotion.end_time) {
                const endDate = new Date(promotion.end_time);
                document.getElementById('promotion-end-time').value = formatDateTimeLocal(endDate);
            }
            
            document.getElementById('add-promotion-title').textContent = '编辑满减活动';
            showModal('add-promotion');
        }
    } catch (error) {
        showToast('加载活动信息失败');
    }
}

async function handleAddPromotion(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-promotion-id').value;
    const name = document.getElementById('promotion-name').value.trim();
    const description = document.getElementById('promotion-description').value.trim();
    const minAmount = parseFloat(document.getElementById('promotion-min-amount').value);
    const discountAmount = parseFloat(document.getElementById('promotion-discount-amount').value);
    const maxDiscount = parseFloat(document.getElementById('promotion-max-discount').value) || 0;
    const isStackable = parseInt(document.getElementById('promotion-is-stackable').value);
    const status = parseInt(document.getElementById('promotion-status').value);
    const startTime = document.getElementById('promotion-start-time').value;
    const endTime = document.getElementById('promotion-end-time').value;
    
    if (!name) {
        showError('promotion-error', '请输入活动名称');
        return;
    }
    if (!minAmount || minAmount <= 0) {
        showError('promotion-error', '请输入有效的满减门槛');
        return;
    }
    if (!discountAmount || discountAmount <= 0) {
        showError('promotion-error', '请输入有效的减免金额');
        return;
    }
    if (discountAmount >= minAmount) {
        showError('promotion-error', '减免金额必须小于满减门槛');
        return;
    }
    if (!startTime || !endTime) {
        showError('promotion-error', '请选择活动有效期');
        return;
    }
    if (new Date(startTime) >= new Date(endTime)) {
        showError('promotion-error', '开始时间必须早于结束时间');
        return;
    }
    
    try {
        const url = editId ? `/api/promotions/${editId}` : '/api/promotions';
        const method = editId ? 'PUT' : 'POST';
        
        const response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name,
                description,
                min_amount: minAmount,
                discount_amount: discountAmount,
                max_discount: maxDiscount,
                is_stackable: isStackable,
                status,
                start_time: startTime,
                end_time: endTime
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('add-promotion');
            clearPromotionForm();
            loadAdminPromotions();
            loadActivePromotions();
            showToast(editId ? '活动更新成功！' : '活动创建成功！');
        } else {
            showError('promotion-error', data.error);
        }
    } catch (error) {
        showError('promotion-error', '操作失败，请重试');
    }
}

async function deletePromotion(promotionId) {
    if (!confirm('确定要删除这个满减活动吗？')) return;
    
    try {
        const response = await fetch(`/api/promotions/${promotionId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadAdminPromotions();
            loadActivePromotions();
            showToast('活动已删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}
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
        
        let promotionDisplay = '';
        if (order.promotion_applied && order.discount_amount > 0) {
            promotionDisplay = `
                <p style="color: #e74c3c; font-size: 13px;">
                    原价: ¥${order.original_total.toFixed(2)} | 优惠: -¥${order.discount_amount.toFixed(2)}
                </p>
            `;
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
                ${promotionDisplay}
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
        const response = await fetch('/api/orders/create-with-promotion', {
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
            pendingOrder.original_total = data.original_total;
            pendingOrder.discount_amount = data.discount_amount;
            pendingOrder.applied_promotions = data.applied_promotions;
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
    
    const originalTotal = pendingOrder.original_total || pendingOrder.total_price;
    const discountAmount = pendingOrder.discount_amount || 0;
    const finalTotal = pendingOrder.total_price;
    
    document.getElementById('checkout-original-total').textContent = originalTotal.toFixed(2);
    document.getElementById('checkout-discount-amount').textContent = discountAmount.toFixed(2);
    document.getElementById('checkout-total').textContent = finalTotal.toFixed(2);
    document.getElementById('checkout-balance').textContent = currentUser.balance.toFixed(2);
    
    const discountRow = document.getElementById('checkout-discount-row');
    const promotionsApplied = document.getElementById('checkout-promotions-applied');
    const promotionsList = document.getElementById('checkout-promotions-list');

    if (discountAmount > 0) {
        discountRow.style.display = 'flex';
        promotionsApplied.style.display = 'block';
        
        const appliedPromotions = pendingOrder.applied_promotions || [];
        if (appliedPromotions.length > 0) {
            promotionsList.innerHTML = appliedPromotions.map(p => `
                <div class="promotion-applied-tag">
                    <span class="promotion-name">${p.promotion_name || p.name}</span>
                    <span class="promotion-discount">-¥${(p.discount_amount || 0).toFixed(2)}</span>
                </div>
            `).join('');
        } else {
            promotionsList.innerHTML = '<div class="promotion-applied-tag"><span class="promotion-name">满减优惠</span></div>';
        }
    } else {
        discountRow.style.display = 'none';
        promotionsApplied.style.display = 'none';
    }
    
    const balanceRow = document.getElementById('balance-row');
    const payBtn = document.getElementById('pay-btn');
    const rechargeBtn = document.getElementById('recharge-btn');
    
    if (currentUser.balance >= finalTotal) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = finalTotal - currentUser.balance;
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

let selectedPromotionId = null;
let pendingCartTotalPrice = 0;
let availablePromotions = [];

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

    pendingCartTotalPrice = totalPrice;
    selectedPromotionId = null;
    availablePromotions = [];

    try {
        const promoResponse = await fetch('/api/promotions/active');
        if (promoResponse.ok) {
            availablePromotions = await promoResponse.json();
        }
    } catch (error) {
        console.error('Load active promotions error:', error);
    }

    pendingCartCheckout = { 
        itemIds, 
        totalPrice: totalPrice, 
        originalTotal: totalPrice,
        discountAmount: 0,
        appliedPromotions: [],
        details 
    };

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

    document.getElementById('cart-checkout-original-total').textContent = totalPrice.toFixed(2);
    document.getElementById('cart-checkout-discount-amount').textContent = '0.00';
    document.getElementById('cart-checkout-total').textContent = totalPrice.toFixed(2);
    document.getElementById('cart-checkout-balance').textContent = currentUser.balance.toFixed(2);

    const discountRow = document.getElementById('cart-checkout-discount-row');
    const promotionsApplied = document.getElementById('cart-checkout-promotions-applied');
    const promotionSelectionSection = document.getElementById('promotion-selection-section');
    const promotionSelectionList = document.getElementById('promotion-selection-list');

    discountRow.style.display = 'none';
    promotionsApplied.style.display = 'none';

    if (availablePromotions.length > 0) {
        promotionSelectionSection.style.display = 'block';
        promotionSelectionList.innerHTML = availablePromotions.map(p => {
            const canApply = totalPrice >= p.min_amount;
            const estimatedDiscount = canApply ? calculateEstimatedDiscount(totalPrice, p) : 0;
            return `
                <div class="promotion-option ${canApply ? '' : 'disabled'}" 
                     data-promotion-id="${p.id}" 
                     onclick="${canApply ? `selectPromotion(${p.id})` : ''}">
                    <div class="promotion-option-header">
                        <input type="radio" name="promotion" value="${p.id}" 
                               ${canApply ? '' : 'disabled'} onchange="selectPromotion(${p.id})">
                        <span class="promotion-option-name">${p.name}</span>
                        ${p.is_stackable ? '<span class="promotion-stackable-small">可叠加</span>' : '<span class="promotion-non-stackable-small">不可叠加</span>'}
                    </div>
                    <div class="promotion-option-detail">
                        <span class="promotion-option-rule">满${p.min_amount.toFixed(0)}减${p.discount_amount.toFixed(0)}</span>
                        ${p.max_discount > 0 ? `<span class="promotion-option-max">最高减${p.max_discount.toFixed(0)}</span>` : ''}
                        ${canApply ? 
                            `<span class="promotion-option-discount">可优惠 ¥${estimatedDiscount.toFixed(2)}</span>` : 
                            `<span class="promotion-option-locked">还需 ¥${(p.min_amount - totalPrice).toFixed(2)}</span>`
                        }
                    </div>
                </div>
            `;
        }).join('') + `
            <div class="promotion-option" data-promotion-id="none" onclick="selectPromotion(null)">
                <div class="promotion-option-header">
                    <input type="radio" name="promotion" value="none" checked onchange="selectPromotion(null)">
                    <span class="promotion-option-name">不使用优惠</span>
                </div>
            </div>
        `;
    } else {
        promotionSelectionSection.style.display = 'none';
    }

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

function calculateEstimatedDiscount(totalPrice, promotion) {
    if (!promotion || totalPrice < promotion.min_amount) {
        return 0;
    }
    
    const times = Math.floor(totalPrice / promotion.min_amount);
    let discount = 0;
    
    if (promotion.is_stackable) {
        discount = times * promotion.discount_amount;
    } else {
        discount = promotion.discount_amount;
    }
    
    if (promotion.max_discount > 0 && discount > promotion.max_discount) {
        discount = promotion.max_discount;
    }
    
    return discount;
}

async function selectPromotion(promotionId) {
    selectedPromotionId = promotionId;
    
    const options = document.querySelectorAll('.promotion-option');
    options.forEach(opt => {
        const isSelected = (promotionId === null && opt.dataset.promotionId === 'none') || 
                           (opt.dataset.promotionId === String(promotionId));
        opt.classList.toggle('selected', isSelected);
    });
    
    const radios = document.querySelectorAll('input[name="promotion"]');
    radios.forEach(radio => {
        const isSelected = (promotionId === null && radio.value === 'none') || 
                           (radio.value === String(promotionId));
        radio.checked = isSelected;
    });
    
    let discountAmount = 0;
    let appliedPromotions = [];
    let finalPrice = pendingCartTotalPrice;
    
    if (promotionId !== null) {
        try {
            const promoResponse = await fetch('/api/promotions/calculate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    total_amount: pendingCartTotalPrice,
                    promotion_id: promotionId
                })
            });

            if (promoResponse.ok) {
                const promoData = await promoResponse.json();
                discountAmount = promoData.discount || 0;
                appliedPromotions = promoData.appliedPromotions || [];
                finalPrice = promoData.finalTotal || pendingCartTotalPrice;
            }
        } catch (error) {
            console.error('Calculate promotion error:', error);
        }
    }
    
    pendingCartCheckout = { 
        ...pendingCartCheckout,
        totalPrice: finalPrice, 
        discountAmount,
        appliedPromotions,
        selectedPromotionId: promotionId
    };
    
    document.getElementById('cart-checkout-discount-amount').textContent = discountAmount.toFixed(2);
    document.getElementById('cart-checkout-total').textContent = finalPrice.toFixed(2);
    
    const discountRow = document.getElementById('cart-checkout-discount-row');
    const promotionsApplied = document.getElementById('cart-checkout-promotions-applied');
    const promotionsList = document.getElementById('cart-checkout-promotions-list');
    
    if (discountAmount > 0) {
        discountRow.style.display = 'flex';
        promotionsApplied.style.display = 'block';
        promotionsList.innerHTML = appliedPromotions.map(p => `
            <div class="promotion-applied-tag">
                <span class="promotion-name">${p.name}</span>
                <span class="promotion-discount">-¥${p.discount_amount.toFixed(2)}</span>
            </div>
        `).join('');
    } else {
        discountRow.style.display = 'none';
        promotionsApplied.style.display = 'none';
    }
    
    const balanceRow = document.getElementById('cart-balance-row');
    const payBtn = document.getElementById('cart-pay-btn');
    const rechargeBtn = document.getElementById('cart-recharge-btn');
    
    if (currentUser.balance >= finalPrice) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = finalPrice - currentUser.balance;
        document.getElementById('cart-checkout-diff').textContent = diff.toFixed(2);
        balanceRow.style.display = 'flex';
        payBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
    }
}

async function payCartCheckout() {
    if (!pendingCartCheckout.itemIds || pendingCartCheckout.itemIds.length === 0) {
        showToast('结算数据异常');
        return;
    }

    const requestBody = { 
        item_ids: pendingCartCheckout.itemIds 
    };
    
    if (pendingCartCheckout.selectedPromotionId) {
        requestBody.promotion_id = pendingCartCheckout.selectedPromotionId;
    }

    try {
        const response = await fetch('/api/cart/checkout-with-promotion', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
        });

        const data = await response.json();

        if (response.ok) {
            hideModal('cart-checkout');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            selectedCartItems.clear();
            await loadCart();
            
            let message = `付款成功！订单号: ${data.order_ids.join(', ')}`;
            if (data.discount_amount > 0) {
                message = `付款成功！优惠 ¥${data.discount_amount.toFixed(2)}，订单号: ${data.order_ids.join(', ')}`;
            }
            showToast(message);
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
