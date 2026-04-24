let currentUser = null;
let currentProduct = null;
let pendingOrder = null;
let cartData = { inStock: [], outOfStock: [], total: 0 };
let selectedInStockItems = new Set();
let selectedOutOfStockItems = new Set();
let pendingCartCheckout = { itemIds: [], totalPrice: 0, details: [] };
let currentCartTab = 'inStock';
let selectedCoupon = null;
let availableCoupons = [];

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
    document.getElementById('add-level-form').addEventListener('submit', handleAddLevel);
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

async function refreshUserInfo() {
    try {
        const response = await fetch('/api/user');
        if (response.ok) {
            const user = await response.json();
            setLoggedInUser(user);
            return user;
        }
    } catch (error) {
        console.error('Refresh user info error:', error);
    }
    return null;
}

function checkNewCoupons(oldUser, newUser) {
    if (!oldUser || !newUser) return [];
    
    const oldClaimedLevels = oldUser.available_levels 
        ? oldUser.available_levels.filter(l => l.is_claimed).map(l => l.id)
        : [];
    
    const newAvailableLevels = newUser.available_levels 
        ? newUser.available_levels.filter(l => !l.is_claimed)
        : [];
    
    const newUnclaimedLevels = newAvailableLevels.filter(l => !oldClaimedLevels.includes(l.id));
    
    return newUnclaimedLevels;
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
    
    if (user.current_level) {
        document.getElementById('level-display').textContent = user.current_level.level_name;
        document.getElementById('level-display').style.display = 'inline-block';
    } else {
        document.getElementById('level-display').style.display = 'none';
    }
    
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
    } else if (page === 'coupons') {
        loadUserCoupons();
    } else if (page === 'admin') {
        switchAdminTab('products');
        loadAdminProducts();
        loadAdminLevels();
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

async function loadAvailableCoupons() {
    try {
        const response = await fetch('/api/user/coupons');
        if (response.ok) {
            const coupons = await response.json();
            availableCoupons = coupons.filter(c => c.is_used === 0);
        }
    } catch (error) {
        console.error('Load coupons error:', error);
        availableCoupons = [];
    }
}

function renderCouponSelector(containerId, onSelect) {
    const container = document.getElementById(containerId);
    if (!container) return;

    let html = '<div class="coupon-selector">';
    html += '<label class="form-label">选择优惠券：</label>';
    
    html += `<div class="coupon-option ${!selectedCoupon ? 'selected' : ''}" onclick="selectCoupon(null, '${containerId}')">
        <div class="coupon-option-text">不使用优惠券</div>
    </div>`;
    
    if (availableCoupons.length > 0) {
        availableCoupons.forEach(coupon => {
            html += `<div class="coupon-option ${selectedCoupon && selectedCoupon.id === coupon.id ? 'selected' : ''}" onclick="selectCoupon(${coupon.id}, '${containerId}')">
                <div class="coupon-option-amount">¥${coupon.amount}</div>
                <div class="coupon-option-desc">${coupon.level_name || '无门槛优惠券'}</div>
            </div>`;
        });
    }
    
    html += '</div>';
    container.innerHTML = html;
}

function selectCoupon(couponId, containerId) {
    if (couponId === null) {
        selectedCoupon = null;
    } else {
        selectedCoupon = availableCoupons.find(c => c.id === couponId) || null;
    }
    
    const couponOptions = document.querySelectorAll(`#${containerId} .coupon-option`);
    couponOptions.forEach(opt => {
        opt.classList.remove('selected');
    });
    
    if (couponId === null) {
        couponOptions[0].classList.add('selected');
    } else {
        couponOptions.forEach((opt, index) => {
            if (index > 0) {
                const coupon = availableCoupons[index - 1];
                if (coupon && coupon.id === couponId) {
                    opt.classList.add('selected');
                }
            }
        });
    }
    
    updateCheckoutSummary();
}

function updateCheckoutSummary() {
    const totalPrice = pendingOrder ? pendingOrder.total_price : (pendingCartCheckout ? pendingCartCheckout.totalPrice : 0);
    const couponDiscount = selectedCoupon ? selectedCoupon.amount : 0;
    const actualPay = Math.max(0, totalPrice - couponDiscount);
    
    const checkoutTotal = document.getElementById('checkout-total');
    const cartCheckoutTotal = document.getElementById('cart-checkout-total');
    const balanceRow = document.getElementById('balance-row');
    const cartBalanceRow = document.getElementById('cart-balance-row');
    const payBtn = document.getElementById('pay-btn');
    const cartPayBtn = document.getElementById('cart-pay-btn');
    const rechargeBtn = document.getElementById('recharge-btn');
    const cartRechargeBtn = document.getElementById('cart-recharge-btn');
    
    if (checkoutTotal && pendingOrder) {
        if (selectedCoupon) {
            checkoutTotal.innerHTML = `
                <span style="text-decoration: line-through; color: #999; font-size: 14px;">¥${pendingOrder.total_price.toFixed(2)}</span>
                <span style="color: #e74c3c; margin-left: 10px;">¥${actualPay.toFixed(2)}</span>
                <span style="color: #27ae60; font-size: 12px; margin-left: 10px;">(已减 ¥${couponDiscount})</span>
            `;
        } else {
            checkoutTotal.textContent = pendingOrder.total_price.toFixed(2);
        }
        
        if (currentUser.balance >= actualPay) {
            balanceRow.style.display = 'none';
            payBtn.style.display = 'inline-block';
            rechargeBtn.style.display = 'none';
        } else {
            const diff = actualPay - currentUser.balance;
            document.getElementById('checkout-diff').textContent = diff.toFixed(2);
            balanceRow.style.display = 'flex';
            payBtn.style.display = 'none';
            rechargeBtn.style.display = 'inline-block';
        }
    }
    
    if (cartCheckoutTotal && pendingCartCheckout) {
        if (selectedCoupon) {
            cartCheckoutTotal.innerHTML = `
                <span style="text-decoration: line-through; color: #999; font-size: 14px;">¥${pendingCartCheckout.totalPrice.toFixed(2)}</span>
                <span style="color: #e74c3c; margin-left: 10px;">¥${actualPay.toFixed(2)}</span>
                <span style="color: #27ae60; font-size: 12px; margin-left: 10px;">(已减 ¥${couponDiscount})</span>
            `;
        } else {
            cartCheckoutTotal.textContent = pendingCartCheckout.totalPrice.toFixed(2);
        }
        
        if (currentUser.balance >= actualPay) {
            cartBalanceRow.style.display = 'none';
            cartPayBtn.style.display = 'inline-block';
            cartRechargeBtn.style.display = 'none';
        } else {
            const diff = actualPay - currentUser.balance;
            document.getElementById('cart-checkout-diff').textContent = diff.toFixed(2);
            cartBalanceRow.style.display = 'flex';
            cartPayBtn.style.display = 'none';
            cartRechargeBtn.style.display = 'inline-block';
        }
    }
}

async function showCheckoutModal() {
    if (!pendingOrder) return;
    
    selectedCoupon = null;
    await loadAvailableCoupons();
    
    document.getElementById('checkout-image').src = currentProduct.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>';
    document.getElementById('checkout-name').textContent = currentProduct.name;
    document.getElementById('checkout-price').textContent = currentProduct.price.toFixed(2);
    document.getElementById('checkout-quantity').textContent = pendingOrder.quantity;
    document.getElementById('checkout-total').textContent = pendingOrder.total_price.toFixed(2);
    document.getElementById('checkout-balance').textContent = currentUser.balance.toFixed(2);
    
    renderCouponSelector('checkout-coupon-selector', updateCheckoutSummary);
    updateCheckoutSummary();
    
    showModal('checkout');
}

async function payOrder() {
    if (!pendingOrder) return;
    
    const oldUser = currentUser ? { ...currentUser, available_levels: currentUser.available_levels ? [...currentUser.available_levels] : [] } : null;
    
    const requestBody = {};
    if (selectedCoupon) {
        requestBody.coupon_id = selectedCoupon.id;
    }
    
    try {
        const response = await fetch(`/api/orders/${pendingOrder.id}/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('checkout');
            
            let successMsg = `付款成功！订单号: ${data.order_id}`;
            if (data.coupon_used) {
                successMsg += ` (使用优惠券优惠 ¥${data.coupon_discount})`;
            }
            
            const newUser = await refreshUserInfo();
            loadProducts();
            loadOrders();
            pendingOrder = null;
            selectedCoupon = null;
            
            const newCoupons = checkNewCoupons(oldUser, newUser);
            if (newCoupons.length > 0) {
                const couponNames = newCoupons.map(l => l.level_name).join('、');
                showToast(successMsg, {
                    action: "showPage('coupons')",
                    actionText: `领取${couponNames}优惠券`
                });
            } else {
                showToast(successMsg);
            }
        } else {
            if (data.error === '余额不足') {
                const required = data.required || (pendingOrder.total_price - (selectedCoupon ? selectedCoupon.amount : 0));
                showToast(`余额不足！需要 ¥${required.toFixed(2)}，当前 ¥${data.current.toFixed(2)}`);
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
    
    container.innerHTML = orders.map(order => `
        <div class="order-card">
            <img src="${order.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                 alt="${order.product_name}" class="order-image">
            <div class="order-info">
                <h4>${order.product_name}</h4>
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
    `).join('');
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

    selectedCoupon = null;
    await loadAvailableCoupons();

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

    renderCouponSelector('cart-checkout-coupon-selector', updateCheckoutSummary);
    updateCheckoutSummary();

    showModal('cart-checkout');
}

async function payCartCheckout() {
    if (!pendingCartCheckout.itemIds || pendingCartCheckout.itemIds.length === 0) {
        showToast('结算数据异常');
        return;
    }

    const oldUser = currentUser ? { ...currentUser, available_levels: currentUser.available_levels ? [...currentUser.available_levels] : [] } : null;

    const requestBody = { item_ids: pendingCartCheckout.itemIds };
    if (selectedCoupon) {
        requestBody.coupon_id = selectedCoupon.id;
    }

    try {
        const response = await fetch('/api/cart/checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
        });

        const data = await response.json();

        if (response.ok) {
            hideModal('cart-checkout');
            
            let successMsg = `付款成功！订单号: ${data.order_ids.join(', ')}`;
            if (data.coupon_used) {
                successMsg += ` (使用优惠券优惠 ¥${data.coupon_discount})`;
            }
            
            const newUser = await refreshUserInfo();
            selectedCartItems.clear();
            selectedCoupon = null;
            await loadCart();
            
            const newCoupons = checkNewCoupons(oldUser, newUser);
            if (newCoupons.length > 0) {
                const couponNames = newCoupons.map(l => l.level_name).join('、');
                showToast(successMsg, {
                    action: "showPage('coupons')",
                    actionText: `领取${couponNames}优惠券`
                });
            } else {
                showToast(successMsg);
            }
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

function switchAdminTab(tab) {
    document.querySelectorAll('.admin-tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.admin-section').forEach(sec => sec.style.display = 'none');
    
    event.target.classList.add('active');
    document.getElementById(`admin-${tab}-section`).style.display = 'block';
}

async function loadUserCoupons() {
    try {
        const userResponse = await fetch('/api/user');
        if (userResponse.ok) {
            const user = await userResponse.json();
            currentUser = user;
            renderLevelProgress(user);
            renderClaimableCoupons(user.available_levels);
        }

        const couponsResponse = await fetch('/api/user/coupons');
        if (couponsResponse.ok) {
            const coupons = await couponsResponse.json();
            renderUserCoupons(coupons);
        }
    } catch (error) {
        console.error('Load coupons error:', error);
    }
}

function renderLevelProgress(user) {
    const progressSection = document.getElementById('level-progress-section');
    const currentLevel = user.current_level;
    const nextLevel = user.next_level;
    const growthValue = user.growth_value;

    let html = `
        <div class="level-current">
            <span class="level-name">${currentLevel ? currentLevel.level_name : '普通会员'}</span>
            <span class="growth-value">成长值: ${growthValue}</span>
        </div>
    `;

    if (nextLevel) {
        const progress = ((growthValue - currentLevel.min_growth) / (nextLevel.min_growth - currentLevel.min_growth)) * 100;
        const progressPercent = Math.min(100, Math.max(0, progress));
        
        html += `
            <div class="level-progress-bar">
                <div class="level-progress-fill" style="width: ${progressPercent}%"></div>
            </div>
            <div class="level-next-info">
                距离 <span class="next-level-name">${nextLevel.level_name}</span> 还差 
                <span class="growth-needed">${(nextLevel.min_growth - growthValue).toFixed(0)}</span> 成长值
            </div>
        `;
    } else {
        html += `
            <div class="level-progress-bar">
                <div class="level-progress-fill" style="width: 100%"></div>
            </div>
            <div class="level-next-info">
                您已达到最高等级！
            </div>
        `;
    }

    progressSection.innerHTML = html;
}

function renderClaimableCoupons(availableLevels) {
    const container = document.getElementById('claimable-coupons-container');
    
    if (!availableLevels || availableLevels.length === 0) {
        container.innerHTML = '<p class="empty-text">暂无可用等级</p>';
        return;
    }

    const unclaimedLevels = availableLevels.filter(l => !l.is_claimed);
    const claimedLevels = availableLevels.filter(l => l.is_claimed);

    if (unclaimedLevels.length === 0) {
        container.innerHTML = '<p class="empty-text">您已领取所有可领取的等级优惠券</p>';
        return;
    }

    container.innerHTML = unclaimedLevels.map(level => `
        <div class="coupon-card available">
            <div class="coupon-left">
                <div class="coupon-amount">¥${level.coupon_amount}</div>
                <div class="coupon-desc">无门槛优惠券</div>
            </div>
            <div class="coupon-right">
                <div class="coupon-level">${level.level_name}</div>
                <div class="coupon-condition">成长值: ${level.min_growth}${level.max_growth ? '-' + level.max_growth : '+'}</div>
                <button class="btn btn-primary btn-small" onclick="claimLevelCoupon(${level.id})">立即领取</button>
            </div>
        </div>
    `).join('');
}

function renderUserCoupons(coupons) {
    const container = document.getElementById('user-coupons-container');
    
    if (!coupons || coupons.length === 0) {
        container.innerHTML = '<p class="empty-text">暂无优惠券</p>';
        return;
    }

    const unusedCoupons = coupons.filter(c => c.is_used === 0);
    const usedCoupons = coupons.filter(c => c.is_used === 1);

    let html = '';

    if (unusedCoupons.length > 0) {
        html += '<h4 style="margin-bottom: 15px;">可使用</h4>';
        html += unusedCoupons.map(coupon => `
            <div class="coupon-card unused">
                <div class="coupon-left">
                    <div class="coupon-amount">¥${coupon.amount}</div>
                    <div class="coupon-desc">无门槛优惠券</div>
                </div>
                <div class="coupon-right">
                    <div class="coupon-level">${coupon.level_name || '专属优惠券'}</div>
                    <div class="coupon-date">领取时间: ${new Date(coupon.created_at).toLocaleDateString('zh-CN')}</div>
                    <div class="coupon-status">未使用</div>
                </div>
            </div>
        `).join('');
    }

    if (usedCoupons.length > 0) {
        html += '<h4 style="margin-bottom: 15px; margin-top: 30px;">已使用</h4>';
        html += usedCoupons.map(coupon => `
            <div class="coupon-card used">
                <div class="coupon-left">
                    <div class="coupon-amount">¥${coupon.amount}</div>
                    <div class="coupon-desc">无门槛优惠券</div>
                </div>
                <div class="coupon-right">
                    <div class="coupon-level">${coupon.level_name || '专属优惠券'}</div>
                    <div class="coupon-date">使用时间: ${coupon.used_at ? new Date(coupon.used_at).toLocaleDateString('zh-CN') : '-'}</div>
                    <div class="coupon-status">已使用</div>
                </div>
            </div>
        `).join('');
    }

    container.innerHTML = html;
}

async function claimLevelCoupon(levelId) {
    try {
        const response = await fetch(`/api/user/claim-level-coupon/${levelId}`, {
            method: 'POST'
        });
        
        const data = await response.json();
        
        if (response.ok) {
            showToast(`恭喜！获得 ¥${data.amount} ${data.level_name} 优惠券`);
            loadUserCoupons();
        } else {
            showToast(data.error || '领取失败');
        }
    } catch (error) {
        showToast('领取失败，请重试');
    }
}

async function loadAdminLevels() {
    try {
        const response = await fetch('/api/admin/levels');
        if (response.ok) {
            const levels = await response.json();
            renderAdminLevels(levels);
        }
    } catch (error) {
        console.error('Load admin levels error:', error);
    }
}

function renderAdminLevels(levels) {
    const container = document.getElementById('admin-levels-container');
    
    if (levels.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📋</div>
                <p>暂无等级配置</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = levels.map(level => `
        <div class="admin-level-card">
            <div class="level-info-main">
                <h4 class="level-name">${level.level_name}</h4>
                <div class="level-growth">
                    成长值范围: ${level.min_growth}${level.max_growth ? ' - ' + level.max_growth : ' 以上'}
                </div>
                <div class="level-coupon">
                    优惠券金额: ¥${level.coupon_amount}
                </div>
            </div>
            <div class="admin-card-actions">
                <button class="btn btn-secondary" onclick="editLevel(${level.id})">编辑</button>
                <button class="btn btn-danger" onclick="deleteLevel(${level.id})">删除</button>
            </div>
        </div>
    `).join('');
}

function clearLevelForm() {
    document.getElementById('edit-level-id').value = '';
    document.getElementById('level-name').value = '';
    document.getElementById('level-min-growth').value = '';
    document.getElementById('level-max-growth').value = '';
    document.getElementById('level-coupon-amount').value = '';
    document.getElementById('level-sort-order').value = '';
    document.getElementById('add-level-title').textContent = '添加等级';
}

async function handleAddLevel(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-level-id').value;
    const levelData = {
        level_name: document.getElementById('level-name').value,
        min_growth: parseFloat(document.getElementById('level-min-growth').value) || 0,
        max_growth: document.getElementById('level-max-growth').value !== '' ? parseFloat(document.getElementById('level-max-growth').value) : null,
        coupon_amount: parseFloat(document.getElementById('level-coupon-amount').value) || 0,
        sort_order: parseInt(document.getElementById('level-sort-order').value) || 0
    };
    
    try {
        let response;
        const url = editId ? `/api/admin/levels/${editId}` : '/api/admin/levels';
        const method = editId ? 'PUT' : 'POST';
        
        response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(levelData)
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('add-level');
            clearLevelForm();
            loadAdminLevels();
            showToast(editId ? '等级更新成功！' : '等级添加成功！');
        } else {
            showError('level-error', data.error);
        }
    } catch (error) {
        showError('level-error', '操作失败，请重试');
    }
}

function editLevel(levelId) {
    fetch(`/api/admin/levels/${levelId}`)
        .then(response => response.json())
        .then(level => {
            document.getElementById('edit-level-id').value = level.id;
            document.getElementById('level-name').value = level.level_name;
            document.getElementById('level-min-growth').value = level.min_growth;
            document.getElementById('level-max-growth').value = level.max_growth !== null ? level.max_growth : '';
            document.getElementById('level-coupon-amount').value = level.coupon_amount;
            document.getElementById('level-sort-order').value = level.sort_order;
            document.getElementById('add-level-title').textContent = '编辑等级';
            showModal('add-level');
        })
        .catch(() => showToast('加载等级信息失败'));
}

async function deleteLevel(levelId) {
    if (!confirm('确定要删除这个等级吗？')) return;
    
    try {
        const response = await fetch(`/api/admin/levels/${levelId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadAdminLevels();
            showToast('等级已删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}
