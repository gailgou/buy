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

    loadUserVipStatus();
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

let currentVipDiscount = null;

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
            currentVipDiscount = data.vip_discount;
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
    
    const vipDiscountRow = document.getElementById('checkout-vip-discount-row');
    
    if (currentVipDiscount && currentVipDiscount.has_vip) {
        const originalPrice = currentVipDiscount.original_price;
        const discountedPrice = currentVipDiscount.discounted_price;
        const saved = originalPrice - discountedPrice;
        
        document.getElementById('checkout-original-price').textContent = originalPrice.toFixed(2);
        document.getElementById('checkout-total').textContent = discountedPrice.toFixed(2);
        document.getElementById('checkout-vip-saved').textContent = saved.toFixed(2);
        document.getElementById('checkout-vip-rate').textContent = getDiscountDisplay(currentVipDiscount.discount_rate);
        
        vipDiscountRow.style.display = 'flex';
    } else {
        document.getElementById('checkout-original-price').textContent = pendingOrder.total_price.toFixed(2);
        document.getElementById('checkout-total').textContent = pendingOrder.total_price.toFixed(2);
        vipDiscountRow.style.display = 'none';
    }
    
    document.getElementById('checkout-balance').textContent = currentUser.balance.toFixed(2);
    
    const balanceRow = document.getElementById('balance-row');
    const payBtn = document.getElementById('pay-btn');
    const rechargeBtn = document.getElementById('recharge-btn');
    
    const totalToPay = (currentVipDiscount && currentVipDiscount.has_vip) 
        ? currentVipDiscount.discounted_price 
        : pendingOrder.total_price;
    
    if (currentUser.balance >= totalToPay) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = totalToPay - currentUser.balance;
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

    let originalTotal = 0;
    const itemIds = [];
    const details = [];

    selectedInStock.forEach(item => {
        const itemTotal = item.price * item.quantity;
        originalTotal += itemTotal;
        itemIds.push(item.id);
        details.push({
            name: item.name,
            image: item.image,
            price: item.price,
            quantity: item.quantity,
            total: itemTotal
        });
    });

    const hasVip = window.currentBestVipCard && window.currentBestVipCard.discount_rate < 1.0;
    const discountRate = hasVip ? window.currentBestVipCard.discount_rate : 1.0;
    const discountedTotal = originalTotal * discountRate;
    const saved = originalTotal - discountedTotal;

    pendingCartCheckout = { 
        itemIds, 
        originalTotal, 
        discountedTotal, 
        discountRate, 
        hasVip, 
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

    const vipDiscountRow = document.getElementById('cart-checkout-vip-discount-row');
    document.getElementById('cart-checkout-original-price').textContent = originalTotal.toFixed(2);
    document.getElementById('cart-checkout-total').textContent = discountedTotal.toFixed(2);
    document.getElementById('cart-checkout-balance').textContent = currentUser.balance.toFixed(2);

    if (hasVip) {
        document.getElementById('cart-checkout-vip-saved').textContent = saved.toFixed(2);
        document.getElementById('cart-checkout-vip-rate').textContent = getDiscountDisplay(discountRate);
        vipDiscountRow.style.display = 'flex';
    } else {
        vipDiscountRow.style.display = 'none';
    }

    const balanceRow = document.getElementById('cart-balance-row');
    const payBtn = document.getElementById('cart-pay-btn');
    const rechargeBtn = document.getElementById('cart-recharge-btn');

    if (currentUser.balance >= discountedTotal) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = discountedTotal - currentUser.balance;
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
        switchAdminTab('products');
        loadAdminProducts();
    } else if (page === 'cart') {
        loadCart();
    } else if (page === 'vip') {
        loadVipCards();
        loadUserVipStatus();
    }
}

let currentSelectedVipCard = null;
let currentVipPurchaseType = 'month';
let currentAdminTab = 'products';

function switchAdminTab(tab) {
    currentAdminTab = tab;
    document.querySelectorAll('#admin-page .tab-btn').forEach(btn => btn.classList.remove('active'));
    
    const buttons = document.querySelectorAll('#admin-page .tab-btn');
    buttons[0].classList.toggle('active', tab === 'products');
    buttons[1].classList.toggle('active', tab === 'vip');

    document.getElementById('admin-products-section').style.display = tab === 'products' ? 'block' : 'none';
    document.getElementById('admin-vip-section').style.display = tab === 'vip' ? 'block' : 'none';

    if (tab === 'vip') {
        loadAdminVipCards();
    }
}

function getLevelColor(level) {
    switch(level) {
        case 'gold': return { bg: '#ffd700', text: '#8B4513', icon: '👑' };
        case 'silver': return { bg: '#c0c0c0', text: '#4a4a4a', icon: '🥈' };
        case 'bronze': return { bg: '#cd7f32', text: '#fff', icon: '🥉' };
        default: return { bg: '#666', text: '#fff', icon: '⭐' };
    }
}

function getDiscountDisplay(rate) {
    const percent = (1 - rate) * 100;
    if (percent === 0) return '无折扣';
    if (percent === 5) return '95折';
    if (percent === 10) return '9折';
    if (percent === 20) return '8折';
    return `${(10 * rate).toFixed(1)}折`;
}

async function loadVipCards() {
    try {
        const response = await fetch('/api/vip/cards');
        if (response.ok) {
            const data = await response.json();
            renderVipCards(data.cards);
        }
    } catch (error) {
        console.error('Load VIP cards error:', error);
    }
}

function renderVipCards(cards) {
    const container = document.getElementById('vip-cards-grid');
    
    if (!cards || cards.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">💳</div>
                <p>暂无可用的VIP卡</p>
            </div>
        `;
        return;
    }

    selectedVipCardOptions = {};
    
    container.innerHTML = cards.map(card => {
        const colors = getLevelColor(card.level);
        const discountText = getDiscountDisplay(card.discount_rate);
        const yearlySaved = (card.monthly_price * 12) - card.yearly_price;
        
        selectedVipCardOptions[card.id] = 'year';
        
        return `
            <div class="vip-card" style="border-color: ${colors.bg}; box-shadow: 0 4px 15px ${colors.bg}33;">
                <div class="vip-card-header" style="background: linear-gradient(135deg, ${colors.bg}, ${colors.bg}dd);">
                    <span class="vip-card-icon">${colors.icon}</span>
                    <span class="vip-card-name">${card.display_name}</span>
                </div>
                <div class="vip-card-body">
                    <div class="vip-discount-badge" style="background: ${colors.bg}; color: ${colors.text};">
                        ${discountText}
                    </div>
                    <p class="vip-card-desc">${card.description || '享受专属购物折扣'}</p>
                    <div class="vip-price-section-selectable" data-card-id="${card.id}">
                        <div class="price-option-selectable" data-type="month" onclick="selectVipOptionOnCard(${JSON.stringify(card).replace(/"/g, '&quot;')}, 'month')">
                            <span class="price-label">月付</span>
                            <span class="price-value">¥${card.monthly_price.toFixed(2)}/月</span>
                        </div>
                        <div class="price-option-selectable featured-selected selected" data-type="year" onclick="selectVipOptionOnCard(${JSON.stringify(card).replace(/"/g, '&quot;')}, 'year')">
                            <span class="price-label">年付</span>
                            <span class="price-value">¥${card.yearly_price.toFixed(2)}/年</span>
                            <span class="price-saved">省 ¥${yearlySaved.toFixed(2)}</span>
                        </div>
                    </div>
                    <div class="vip-card-actions">
                        <button class="btn btn-primary btn-block" onclick="purchaseVipCard(${JSON.stringify(card).replace(/"/g, '&quot;')})">立即开通</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

let selectedVipCardOptions = {};

function selectVipOptionOnCard(card, type) {
    if (card && card.id) {
        selectedVipCardOptions[card.id] = type;
    }
    
    const parent = event.target.closest('.vip-price-section-selectable');
    if (parent) {
        parent.querySelectorAll('.price-option-selectable').forEach(opt => {
            opt.classList.remove('selected');
        });
        event.target.closest('.price-option-selectable').classList.add('selected');
    }
}

function purchaseVipCard(card) {
    const selectedType = selectedVipCardOptions[card.id] || 'year';
    openVipPurchaseModal(card, selectedType);
}

async function loadUserVipStatus() {
    try {
        const response = await fetch('/api/vip/my-status');
        if (response.ok) {
            const data = await response.json();
            renderUserVipStatus(data);
        }
    } catch (error) {
        console.error('Load user VIP status error:', error);
    }
}

function renderUserVipStatus(data) {
    const statusSection = document.getElementById('my-vip-status');
    const vipBadge = document.getElementById('vip-badge');
    
    if (data.hasVip && data.bestCard) {
        const colors = getLevelColor(data.bestCard.level);
        const discountText = getDiscountDisplay(data.bestCard.discount_rate);
        const endDate = new Date(data.bestCard.end_time);
        
        window.currentBestVipCard = data.bestCard;
        
        statusSection.style.display = 'block';
        statusSection.innerHTML = `
            <div class="current-vip-card" style="border-color: ${colors.bg};">
                <div class="current-vip-info">
                    <div class="current-vip-icon" style="background: ${colors.bg}; color: ${colors.text};">
                        ${colors.icon}
                    </div>
                    <div class="current-vip-details">
                        <h4>${data.bestCard.display_name}</h4>
                        <p class="current-vip-discount">购物享受 ${discountText} 优惠</p>
                        <p class="current-vip-expiry">有效期至: ${endDate.toLocaleDateString('zh-CN')}</p>
                    </div>
                </div>
                <div class="current-vip-action">
                    <button class="btn btn-secondary" onclick="renewCurrentVip()">续费</button>
                </div>
            </div>
        `;

        vipBadge.style.display = 'inline-block';
        vipBadge.style.background = colors.bg;
        vipBadge.style.color = colors.text;
        vipBadge.textContent = `${colors.icon} ${data.bestCard.display_name}`;
    } else {
        statusSection.style.display = 'none';
        vipBadge.style.display = 'none';
    }

    const historySection = document.getElementById('vip-history-section');
    const historyList = document.getElementById('vip-history-list');
    
    if (data.history && data.history.length > 0) {
        historySection.style.display = 'block';
        historyList.innerHTML = data.history.map(item => {
            const colors = getLevelColor(item.level);
            const isActive = item.is_active && new Date(item.end_time) > new Date();
            
            return `
                <div class="vip-history-item ${isActive ? 'active' : 'expired'}">
                    <div class="history-vip-icon" style="background: ${colors.bg}22; color: ${colors.bg};">
                        ${colors.icon}
                    </div>
                    <div class="history-vip-info">
                        <h5>${item.display_name}</h5>
                        <p>购买类型: ${item.purchase_type === 'year' ? '年付' : '月付'}</p>
                        <p>实付: ¥${item.paid_price.toFixed(2)} ${item.original_price !== item.paid_price ? `<span class="original-price">原价 ¥${item.original_price.toFixed(2)}</span>` : ''}</p>
                        <p>有效期: ${new Date(item.start_time).toLocaleDateString('zh-CN')} 至 ${new Date(item.end_time).toLocaleDateString('zh-CN')}</p>
                    </div>
                    <span class="history-status ${isActive ? 'active' : 'expired'}">
                        ${isActive ? '有效' : '已过期'}
                    </span>
                </div>
            `;
        }).join('');
    } else {
        historySection.style.display = 'none';
    }
}

function renewCurrentVip() {
    if (!window.currentBestVipCard) {
        showPage('vip');
        return;
    }
    
    const card = {
        id: window.currentBestVipCard.vip_card_id,
        level: window.currentBestVipCard.level,
        display_name: window.currentBestVipCard.display_name,
        monthly_price: window.currentBestVipCard.monthly_price,
        yearly_price: window.currentBestVipCard.yearly_price,
        discount_rate: window.currentBestVipCard.discount_rate,
        description: window.currentBestVipCard.description
    };
    
    openVipPurchaseModal(card, 'month');
}

function openVipPurchaseModal(card, defaultType = 'month') {
    if (!currentUser) {
        showToast('请先登录');
        showModal('login');
        return;
    }

    currentSelectedVipCard = card;
    currentVipPurchaseType = defaultType;

    const colors = getLevelColor(card.level);
    const discountText = getDiscountDisplay(card.discount_rate);
    const detailsContainer = document.getElementById('vip-purchase-details');
    
    detailsContainer.innerHTML = `
        <div class="vip-purchase-card-info">
            <div class="purchase-vip-icon" style="background: ${colors.bg}; color: ${colors.text};">
                ${colors.icon}
            </div>
            <div class="purchase-vip-info">
                <h4>${card.display_name}</h4>
                <p>购物享受 ${discountText} 优惠</p>
            </div>
        </div>
    `;

    document.getElementById('vip-month-price').textContent = `¥${card.monthly_price.toFixed(2)}/月`;
    document.getElementById('vip-year-price').textContent = `¥${card.yearly_price.toFixed(2)}/年 (9折优惠)`;
    document.getElementById('vip-purchase-balance').textContent = currentUser.balance.toFixed(2);

    selectVipPurchaseType(defaultType);
    showModal('vip-purchase');
}

function selectVipPurchaseType(type) {
    currentVipPurchaseType = type;
    
    document.getElementById('vip-type-month').checked = type === 'month';
    document.getElementById('vip-type-year').checked = type === 'year';

    const totalPrice = type === 'year' 
        ? currentSelectedVipCard.yearly_price 
        : currentSelectedVipCard.monthly_price;
    
    document.getElementById('vip-purchase-total').textContent = totalPrice.toFixed(2);

    const canPay = currentUser.balance >= totalPrice;
    const purchaseBtn = document.getElementById('vip-purchase-btn');
    const rechargeBtn = document.getElementById('vip-recharge-btn');

    if (canPay) {
        purchaseBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        purchaseBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
    }

    document.getElementById('vip-purchase-error').style.display = 'none';
}

async function confirmVipPurchase() {
    if (!currentSelectedVipCard) return;

    try {
        const response = await fetch('/api/vip/purchase', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                vip_card_id: currentSelectedVipCard.id,
                purchase_type: currentVipPurchaseType
            })
        });

        const data = await response.json();

        if (response.ok) {
            hideModal('vip-purchase');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            
            const purchased = data.purchasedCard;
            showToast(`${data.message}！${purchased.display_name} 已开通至 ${new Date(purchased.end_time).toLocaleDateString('zh-CN')}`);
            
            loadVipCards();
            loadUserVipStatus();
        } else {
            if (data.error === '余额不足') {
                document.getElementById('vip-purchase-error').textContent = `余额不足！需要 ¥${data.required.toFixed(2)}，当前 ¥${data.current.toFixed(2)}`;
                document.getElementById('vip-purchase-error').style.display = 'block';
                
                document.getElementById('vip-purchase-btn').style.display = 'none';
                document.getElementById('vip-recharge-btn').style.display = 'inline-block';
            } else {
                showToast(data.error || '购买失败');
            }
        }
    } catch (error) {
        console.error('Purchase VIP error:', error);
        showToast('购买失败，请重试');
    }
}

async function loadAdminVipCards() {
    try {
        const response = await fetch('/api/admin/vip/cards');
        if (response.ok) {
            const data = await response.json();
            renderAdminVipCards(data.cards, data.activeStats);
        }
    } catch (error) {
        console.error('Load admin VIP cards error:', error);
    }
}

function renderAdminVipCards(cards, stats) {
    const container = document.getElementById('admin-vip-grid');
    
    if (!cards || cards.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">💳</div>
                <p>暂无VIP卡配置</p>
                <button class="btn btn-primary" onclick="showModal('add-vip-card')">添加VIP卡</button>
            </div>
        `;
        return;
    }

    container.innerHTML = cards.map(card => {
        const colors = getLevelColor(card.level);
        const discountText = getDiscountDisplay(card.discount_rate);
        const activeCount = stats[card.id] || 0;
        
        return `
            <div class="admin-vip-card" style="border-left: 4px solid ${colors.bg};">
                <div class="admin-vip-header">
                    <span class="admin-vip-icon" style="background: ${colors.bg}; color: ${colors.text};">
                        ${colors.icon}
                    </span>
                    <div class="admin-vip-info">
                        <h4>${card.display_name}</h4>
                        <p class="admin-vip-level">等级标识: ${card.level}</p>
                    </div>
                    <span class="admin-vip-status ${card.is_active ? 'active' : 'inactive'}">
                        ${card.is_active ? '已启用' : '已禁用'}
                    </span>
                </div>
                <div class="admin-vip-details">
                    <div class="detail-row">
                        <span class="detail-label">购物折扣</span>
                        <span class="detail-value">${discountText}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">月费</span>
                        <span class="detail-value">¥${card.monthly_price.toFixed(2)}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">年费</span>
                        <span class="detail-value">¥${card.yearly_price.toFixed(2)}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">当前用户数</span>
                        <span class="detail-value">${activeCount} 人</span>
                    </div>
                </div>
                <div class="admin-vip-actions">
                    <button class="btn btn-secondary btn-small" onclick="editVipCard(${card.id})">编辑</button>
                    <button class="btn ${card.is_active ? 'btn-danger' : 'btn-success'} btn-small" onclick="toggleVipCard(${card.id}, ${card.is_active})">
                        ${card.is_active ? '禁用' : '启用'}
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function clearVipForm() {
    document.getElementById('edit-vip-id').value = '';
    document.getElementById('vip-level').value = '';
    document.getElementById('vip-display-name').value = '';
    document.getElementById('vip-description').value = '';
    document.getElementById('vip-monthly-price').value = '';
    document.getElementById('vip-yearly-price').value = '';
    document.getElementById('vip-discount-rate').value = '';
    document.getElementById('vip-yearly-discount').value = '0.9';
    document.getElementById('vip-is-active').checked = true;
    document.getElementById('add-vip-title').textContent = '添加VIP卡';
    document.getElementById('vip-level').disabled = false;
    document.getElementById('vip-card-error').style.display = 'none';
}

async function editVipCard(cardId) {
    try {
        const response = await fetch(`/api/admin/vip/cards/${cardId}`);
        if (response.ok) {
            const card = await response.json();
            
            document.getElementById('edit-vip-id').value = card.id;
            document.getElementById('vip-level').value = card.level;
            document.getElementById('vip-display-name').value = card.display_name;
            document.getElementById('vip-description').value = card.description || '';
            document.getElementById('vip-monthly-price').value = card.monthly_price;
            document.getElementById('vip-yearly-price').value = card.yearly_price;
            document.getElementById('vip-discount-rate').value = card.discount_rate;
            document.getElementById('vip-yearly-discount').value = card.yearly_discount_rate;
            document.getElementById('vip-is-active').checked = card.is_active === 1;
            document.getElementById('add-vip-title').textContent = '编辑VIP卡';
            document.getElementById('vip-level').disabled = true;
            
            showModal('add-vip-card');
        }
    } catch (error) {
        console.error('Edit VIP card error:', error);
        showToast('加载VIP卡信息失败');
    }
}

async function toggleVipCard(cardId, currentActive) {
    try {
        const response = await fetch(`/api/admin/vip/cards/${cardId}/toggle`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' }
        });

        if (response.ok) {
            const data = await response.json();
            showToast(data.message);
            loadAdminVipCards();
        }
    } catch (error) {
        console.error('Toggle VIP card error:', error);
        showToast('操作失败');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const vipForm = document.getElementById('add-vip-form');
    if (vipForm) {
        vipForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const editId = document.getElementById('edit-vip-id').value;
            const level = document.getElementById('vip-level').value;
            const displayName = document.getElementById('vip-display-name').value;
            const description = document.getElementById('vip-description').value;
            const monthlyPrice = parseFloat(document.getElementById('vip-monthly-price').value);
            const yearlyPrice = parseFloat(document.getElementById('vip-yearly-price').value);
            const discountRate = parseFloat(document.getElementById('vip-discount-rate').value);
            const yearlyDiscount = parseFloat(document.getElementById('vip-yearly-discount').value) || 0.9;
            const isActive = document.getElementById('vip-is-active').checked;

            if (!level || !displayName || isNaN(monthlyPrice) || isNaN(discountRate)) {
                document.getElementById('vip-card-error').textContent = '请填写所有必填项';
                document.getElementById('vip-card-error').style.display = 'block';
                return;
            }

            if (discountRate < 0 || discountRate > 1) {
                document.getElementById('vip-card-error').textContent = '折扣率必须在0-1之间';
                document.getElementById('vip-card-error').style.display = 'block';
                return;
            }

            try {
                let response;
                const body = {
                    level,
                    display_name: displayName,
                    description,
                    monthly_price: monthlyPrice,
                    yearly_price: yearlyPrice,
                    discount_rate: discountRate,
                    yearly_discount_rate: yearlyDiscount,
                    is_active: isActive
                };

                if (editId) {
                    response = await fetch(`/api/admin/vip/cards/${editId}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(body)
                    });
                } else {
                    response = await fetch('/api/admin/vip/cards', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(body)
                    });
                }

                if (response.ok) {
                    hideModal('add-vip-card');
                    clearVipForm();
                    loadAdminVipCards();
                    showToast(editId ? 'VIP卡更新成功' : 'VIP卡添加成功');
                } else {
                    const data = await response.json();
                    document.getElementById('vip-card-error').textContent = data.error || '操作失败';
                    document.getElementById('vip-card-error').style.display = 'block';
                }
            } catch (error) {
                console.error('Save VIP card error:', error);
                document.getElementById('vip-card-error').textContent = '操作失败，请重试';
                document.getElementById('vip-card-error').style.display = 'block';
            }
        });
    }
});
