let currentUser = null;
let currentProduct = null;
let pendingOrder = null;
let cartData = { inStock: [], outOfStock: [], total: 0 };
let selectedInStockItems = new Set();
let selectedOutOfStockItems = new Set();
let pendingCartCheckout = { itemIds: [], totalPrice: 0, details: [] };
let currentCartTab = 'inStock';
let currentAdminTab = 'products';
let allProducts = [];
let selectedDiscountProducts = [];
let editingDiscountId = null;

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
    document.getElementById('discount-form').addEventListener('submit', handleSaveDiscount);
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

    const itemIds = selectedInStock.map(item => item.id);
    const discountInfo = await loadCartDiscounts(itemIds);
    const details = [];

    selectedInStock.forEach(item => {
        const itemTotal = item.price * item.quantity;
        
        const discountItem = discountInfo ? discountInfo.items?.find(i => i.id === item.id) : null;
        const finalPrice = discountItem ? discountItem.final_price : item.price;
        const discountAmount = discountItem ? discountItem.discount_amount : 0;
        
        details.push({
            name: item.name,
            image: item.image,
            price: item.price,
            final_price: finalPrice,
            discount_amount: discountAmount,
            quantity: item.quantity,
            total: itemTotal,
            final_total: finalPrice * item.quantity,
            applied_discount: discountItem?.applied_discount
        });
    });

    const originalTotal = discountInfo ? discountInfo.original_total : 
        details.reduce((sum, d) => sum + d.total, 0);
    const discountTotal = discountInfo ? discountInfo.discount_total : 0;
    const finalTotal = discountInfo ? discountInfo.final_total : originalTotal;

    pendingCartCheckout = { itemIds, totalPrice: finalTotal, details };

    document.getElementById('cart-checkout-items').innerHTML = details.map(item => `
        <div class="checkout-item">
            <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" alt="${item.name}">
            <div class="checkout-info">
                <h4>${item.name}</h4>
                <p>单价: 
                    ${item.discount_amount > 0 ? `
                        <span class="original-price-striked">¥${item.price.toFixed(2)}</span>
                        <span class="discounted-price">¥${item.final_price.toFixed(2)}</span>
                    ` : `¥${item.price.toFixed(2)}`}
                </p>
                <p>数量: ${item.quantity} 件</p>
                <p style="font-weight: 600; color: #e74c3c;">
                    小计: 
                    ${item.discount_amount > 0 ? `
                        <span class="original-price-striked">¥${item.total.toFixed(2)}</span>
                        <span class="discounted-price">¥${item.final_total.toFixed(2)}</span>
                        <span class="discount-badge">-¥${(item.discount_amount).toFixed(2)}</span>
                    ` : `¥${item.total.toFixed(2)}`}
                </p>
                ${item.applied_discount ? `
                    <p class="discount-info">
                        优惠: ${item.applied_discount.name} 
                        ${item.applied_discount.tier ? `(买${item.applied_discount.tier.quantity}件${(item.applied_discount.discount_rate * 10).toFixed(1)}折)` : ''}
                    </p>
                ` : ''}
            </div>
        </div>
    `).join('');

    if (discountTotal > 0) {
        document.getElementById('cart-checkout-total').innerHTML = `
            <span class="original-price-striked">¥${originalTotal.toFixed(2)}</span>
            <span class="discount-badge">-¥${discountTotal.toFixed(2)}</span>
            <span class="discounted-price">¥${finalTotal.toFixed(2)}</span>
        `;
    } else {
        document.getElementById('cart-checkout-total').textContent = originalTotal.toFixed(2);
    }
    document.getElementById('cart-checkout-balance').textContent = currentUser.balance.toFixed(2);

    const balanceRow = document.getElementById('cart-balance-row');
    const payBtn = document.getElementById('cart-pay-btn');
    const rechargeBtn = document.getElementById('cart-recharge-btn');

    if (currentUser.balance >= finalTotal) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = finalTotal - currentUser.balance;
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
        switchAdminTab('products');
    } else if (page === 'cart') {
        loadCart();
    } else if (page === 'combo-zone') {
        loadComboZone();
    }
}

function switchAdminTab(tab) {
    currentAdminTab = tab;
    document.querySelectorAll('.admin-tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.admin-section').forEach(section => section.style.display = 'none');
    
    const tabBtn = document.querySelector(`.admin-tab-btn[onclick="switchAdminTab('${tab}')"]`);
    if (tabBtn) tabBtn.classList.add('active');
    
    document.getElementById(`admin-${tab}-section`).style.display = 'block';
    
    if (tab === 'discounts') {
        loadDiscounts();
    }
}

async function loadComboZone() {
    try {
        const response = await fetch('/api/discounts/combo/zone');
        const combos = await response.json();
        renderComboZone(combos);
    } catch (error) {
        console.error('Load combo zone error:', error);
        showToast('加载组合专区失败');
    }
}

function renderComboZone(combos) {
    const container = document.getElementById('combo-zone-container');
    
    if (combos.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎁</div>
                <p>暂无组合优惠活动</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = combos.map(combo => {
        const groups = Object.keys(combo.grouped_products || {}).map(Number).sort((a, b) => a - b);
        const tiersHtml = (combo.tiers || []).sort((a, b) => a.quantity - b.quantity).map(tier => 
            `<span class="tier-badge">买${tier.quantity}件${(tier.discount * 10).toFixed(1)}折</span>`
        ).join(' ');
        
        return `
            <div class="combo-card">
                <div class="combo-header">
                    <h3>${combo.name}</h3>
                    <div class="combo-tiers">${tiersHtml}</div>
                </div>
                ${combo.description ? `<p class="combo-desc">${combo.description}</p>` : ''}
                <div class="combo-groups">
                    ${groups.map(group => {
                        const products = combo.grouped_products[group] || [];
                        return `
                            <div class="combo-group">
                                <div class="group-label">${groups.length > 1 ? `组 ${group + 1}` : '组合商品'}</div>
                                <div class="combo-products">
                                    ${products.map(prod => `
                                        <div class="combo-product-item ${prod.stock <= 0 ? 'out-of-stock' : ''}">
                                            <img src="${prod.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                                                 alt="${prod.name}">
                                            <div class="combo-product-info">
                                                <p class="combo-product-name">${prod.name}</p>
                                                <p class="combo-product-price">¥${prod.price.toFixed(2)}</p>
                                                <p class="combo-product-stock ${prod.stock <= 10 ? 'low' : ''}">
                                                    库存: ${prod.stock} 件
                                                </p>
                                            </div>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
                <div class="combo-actions">
                    <button class="btn btn-primary btn-large" onclick="addComboToCart(${combo.id})">
                        🛒 一键加入购物车
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

async function addComboToCart(discountId) {
    try {
        const response = await fetch('/api/cart/add-combo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ discount_id: discountId })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            showToast(`已添加 ${data.added_count} 件商品到购物车`, {
                action: "showPage('cart')",
                actionText: '去购物车'
            });
            await loadCart();
        } else {
            showToast(data.error || '添加失败');
        }
    } catch (error) {
        console.error('Add combo error:', error);
        showToast('添加组合失败');
    }
}

async function loadDiscounts() {
    try {
        const response = await fetch('/api/discounts');
        const discounts = await response.json();
        renderDiscounts(discounts);
    } catch (error) {
        console.error('Load discounts error:', error);
        showToast('加载折扣规则失败');
    }
}

function renderDiscounts(discounts) {
    const container = document.getElementById('discounts-container');
    
    if (discounts.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🏷️</div>
                <p>暂无折扣规则</p>
            </div>
        `;
        return;
    }
    
    const typeLabels = {
        'same_product': '同商品多件',
        'cross_product': '跨商品满件',
        'combo': '组合打折'
    };
    
    container.innerHTML = discounts.map(discount => {
        const tiersHtml = (discount.tiers || []).sort((a, b) => a.quantity - b.quantity).map(tier => 
            `<span class="tier-badge">${tier.quantity}件${(tier.discount * 10).toFixed(1)}折</span>`
        ).join(' ');
        
        const productsCount = (discount.products || []).length;
        
        return `
            <div class="discount-card ${discount.is_active ? 'active' : 'inactive'}">
                <div class="discount-header">
                    <div>
                        <h3>${discount.name}</h3>
                        <span class="discount-type">${typeLabels[discount.type] || discount.type}</span>
                        <span class="discount-badge ${discount.is_active ? 'badge-active' : 'badge-inactive'}">
                            ${discount.is_active ? '已启用' : '已禁用'}
                        </span>
                    </div>
                </div>
                <div class="discount-body">
                    ${discount.description ? `<p class="discount-desc">${discount.description}</p>` : ''}
                    <div class="discount-tiers">
                        <strong>阶梯折扣:</strong> ${tiersHtml || '无'}
                    </div>
                    ${discount.threshold_type ? `
                        <div class="discount-threshold">
                            <strong>门槛:</strong> ${discount.threshold_type === 'amount' ? `满 ¥${discount.threshold_value}` : `满 ${discount.threshold_value} 件`}
                        </div>
                    ` : ''}
                    <div class="discount-products">
                        <strong>关联商品:</strong> ${productsCount > 0 ? `${productsCount} 件商品` : '全部商品'}
                    </div>
                    ${discount.start_time || discount.end_time ? `
                        <div class="discount-time">
                            <strong>时间:</strong> 
                            ${discount.start_time ? `开始: ${new Date(discount.start_time).toLocaleString('zh-CN')}` : ''}
                            ${discount.end_time ? ` 结束: ${new Date(discount.end_time).toLocaleString('zh-CN')}` : ''}
                        </div>
                    ` : ''}
                </div>
                <div class="discount-actions">
                    <button class="btn btn-secondary" onclick="toggleDiscount(${discount.id}, ${discount.is_active})">
                        ${discount.is_active ? '禁用' : '启用'}
                    </button>
                    <button class="btn btn-secondary" onclick="editDiscount(${discount.id})">编辑</button>
                    <button class="btn btn-danger" onclick="deleteDiscount(${discount.id})">删除</button>
                </div>
            </div>
        `;
    }).join('');
}

async function toggleDiscount(id, currentStatus) {
    try {
        const response = await fetch(`/api/discounts/${id}/toggle`, {
            method: 'PUT'
        });
        
        const data = await response.json();
        
        if (response.ok) {
            showToast(data.is_active ? '已启用折扣' : '已禁用折扣');
            loadDiscounts();
        } else {
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        console.error('Toggle discount error:', error);
        showToast('操作失败');
    }
}

async function deleteDiscount(id) {
    if (!confirm('确定要删除这个折扣规则吗？')) return;
    
    try {
        const response = await fetch(`/api/discounts/${id}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            showToast('折扣规则已删除');
            loadDiscounts();
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        console.error('Delete discount error:', error);
        showToast('删除失败');
    }
}

async function editDiscount(id) {
    try {
        const response = await fetch(`/api/discounts/${id}`);
        const discount = await response.json();
        
        if (!response.ok) {
            showToast(discount.error || '加载失败');
            return;
        }
        
        editingDiscountId = id;
        document.getElementById('edit-discount-id').value = id;
        document.getElementById('discount-title').textContent = '编辑折扣';
        document.getElementById('discount-name').value = discount.name || '';
        document.getElementById('discount-type').value = discount.type || 'same_product';
        document.getElementById('discount-description').value = discount.description || '';
        document.getElementById('threshold-type').value = discount.threshold_type || '';
        document.getElementById('threshold-value').value = discount.threshold_value || '';
        document.getElementById('discount-active').checked = discount.is_active === 1;
        
        if (discount.start_time) {
            document.getElementById('discount-start-time').value = new Date(discount.start_time).toISOString().slice(0, 16);
        }
        if (discount.end_time) {
            document.getElementById('discount-end-time').value = new Date(discount.end_time).toISOString().slice(0, 16);
        }
        
        renderTiers(discount.tiers || []);
        
        selectedDiscountProducts = (discount.products || []).map(p => ({
            product_id: p.product_id,
            name: p.name,
            price: p.price,
            combo_group: p.combo_group
        }));
        
        onDiscountTypeChange();
        onThresholdTypeChange();
        renderSelectedProducts();
        
        showModal('discount');
    } catch (error) {
        console.error('Edit discount error:', error);
        showToast('加载折扣信息失败');
    }
}

function showDiscountModal() {
    editingDiscountId = null;
    document.getElementById('edit-discount-id').value = '';
    document.getElementById('discount-title').textContent = '添加新折扣';
    document.getElementById('discount-name').value = '';
    document.getElementById('discount-type').value = 'same_product';
    document.getElementById('discount-description').value = '';
    document.getElementById('threshold-type').value = '';
    document.getElementById('threshold-value').value = '';
    document.getElementById('discount-active').checked = true;
    document.getElementById('discount-start-time').value = '';
    document.getElementById('discount-end-time').value = '';
    
    selectedDiscountProducts = [];
    
    renderTiers([{ quantity: 2, discount: 0.9 }]);
    onDiscountTypeChange();
    onThresholdTypeChange();
    renderSelectedProducts();
    
    showModal('discount');
}

function renderTiers(tiers) {
    const container = document.getElementById('tiers-container');
    
    if (!tiers || tiers.length === 0) {
        tiers = [{ quantity: 2, discount: 0.9 }];
    }
    
    container.innerHTML = tiers.map((tier, index) => `
        <div class="tier-row">
            <span class="tier-label">达到</span>
            <input type="number" class="tier-qty" min="1" value="${tier.quantity}" placeholder="件数">
            <span class="tier-label">件，享受</span>
            <input type="number" class="tier-discount" min="0.01" max="1" step="0.01" value="${tier.discount}" placeholder="折扣率">
            <span class="tier-label">折</span>
            ${tiers.length > 1 ? `<button type="button" class="btn btn-danger btn-small" onclick="removeTier(this)">删除</button>` : ''}
        </div>
    `).join('');
}

function addTier() {
    const container = document.getElementById('tiers-container');
    const newTier = document.createElement('div');
    newTier.className = 'tier-row';
    newTier.innerHTML = `
        <span class="tier-label">达到</span>
        <input type="number" class="tier-qty" min="1" value="3" placeholder="件数">
        <span class="tier-label">件，享受</span>
        <input type="number" class="tier-discount" min="0.01" max="1" step="0.01" value="0.8" placeholder="折扣率">
        <span class="tier-label">折</span>
        <button type="button" class="btn btn-danger btn-small" onclick="removeTier(this)">删除</button>
    `;
    container.appendChild(newTier);
}

function removeTier(btn) {
    const container = document.getElementById('tiers-container');
    if (container.children.length > 1) {
        btn.closest('.tier-row').remove();
    }
}

function onDiscountTypeChange() {
    const type = document.getElementById('discount-type').value;
    const productsSection = document.getElementById('discount-products-section');
    
    if (type === 'same_product' || type === 'cross_product' || type === 'combo') {
        productsSection.style.display = 'block';
        loadAllProducts();
    } else {
        productsSection.style.display = 'none';
    }
}

function onThresholdTypeChange() {
    const type = document.getElementById('threshold-type').value;
    const valueGroup = document.getElementById('threshold-value-group');
    const label = document.getElementById('threshold-label');
    
    if (type) {
        valueGroup.style.display = 'block';
        label.textContent = type === 'amount' ? '门槛金额 (¥)' : '门槛数量 (件)';
    } else {
        valueGroup.style.display = 'none';
    }
}

async function loadAllProducts() {
    try {
        const response = await fetch('/api/products');
        allProducts = await response.json();
        renderProductSelectList(allProducts);
    } catch (error) {
        console.error('Load products error:', error);
    }
}

function renderProductSelectList(products) {
    const container = document.getElementById('product-select-list');
    
    container.innerHTML = products.map(product => {
        const isSelected = selectedDiscountProducts.some(p => p.product_id === product.id);
        return `
            <div class="product-select-item ${isSelected ? 'selected' : ''}" 
                 onclick="toggleProductSelection(${product.id}, '${product.name.replace(/'/g, "\\'")}', ${product.price})">
                <span class="product-check">${isSelected ? '✓' : ''}</span>
                <span class="product-name">${product.name}</span>
                <span class="product-price">¥${product.price.toFixed(2)}</span>
            </div>
        `;
    }).join('');
}

function toggleProductSelection(productId, productName, productPrice) {
    const index = selectedDiscountProducts.findIndex(p => p.product_id === productId);
    
    if (index > -1) {
        selectedDiscountProducts.splice(index, 1);
    } else {
        selectedDiscountProducts.push({
            product_id: productId,
            name: productName,
            price: productPrice,
            combo_group: 0
        });
    }
    
    renderProductSelectList(allProducts);
    renderSelectedProducts();
}

function renderSelectedProducts() {
    const container = document.getElementById('selected-products');
    
    if (selectedDiscountProducts.length === 0) {
        container.innerHTML = '<p class="no-selection">已选择 0 件商品（不选择则应用于全部商品）</p>';
        return;
    }
    
    const type = document.getElementById('discount-type').value;
    
    container.innerHTML = `
        <div class="selected-header">已选择 ${selectedDiscountProducts.length} 件商品:</div>
        ${selectedDiscountProducts.map((prod, index) => `
            <div class="selected-product-item">
                <span class="selected-product-name">${prod.name}</span>
                <span class="selected-product-price">¥${prod.price.toFixed(2)}</span>
                ${type === 'combo' ? `
                    <select class="combo-group-select" onchange="updateComboGroup(${index}, this.value)">
                        <option value="0" ${prod.combo_group === 0 ? 'selected' : ''}>组 1</option>
                        <option value="1" ${prod.combo_group === 1 ? 'selected' : ''}>组 2</option>
                        <option value="2" ${prod.combo_group === 2 ? 'selected' : ''}>组 3</option>
                    </select>
                ` : ''}
                <button type="button" class="btn btn-danger btn-small" onclick="removeSelectedProduct(${prod.product_id})">×</button>
            </div>
        `).join('')}
    `;
}

function updateComboGroup(index, group) {
    if (selectedDiscountProducts[index]) {
        selectedDiscountProducts[index].combo_group = parseInt(group);
    }
}

function removeSelectedProduct(productId) {
    selectedDiscountProducts = selectedDiscountProducts.filter(p => p.product_id !== productId);
    renderProductSelectList(allProducts);
    renderSelectedProducts();
}

function filterProducts() {
    const searchTerm = document.getElementById('product-search').value.toLowerCase();
    const filtered = allProducts.filter(p => 
        p.name.toLowerCase().includes(searchTerm)
    );
    renderProductSelectList(filtered);
}

async function handleSaveDiscount(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-discount-id').value;
    const name = document.getElementById('discount-name').value.trim();
    const type = document.getElementById('discount-type').value;
    const description = document.getElementById('discount-description').value.trim();
    const thresholdType = document.getElementById('threshold-type').value;
    const thresholdValue = parseFloat(document.getElementById('threshold-value').value) || null;
    const isActive = document.getElementById('discount-active').checked;
    const startTime = document.getElementById('discount-start-time').value || null;
    const endTime = document.getElementById('discount-end-time').value || null;
    
    if (!name) {
        showError('discount-error', '请输入折扣名称');
        return;
    }
    
    const tierRows = document.querySelectorAll('.tier-row');
    const tiers = [];
    for (const row of tierRows) {
        const qty = parseInt(row.querySelector('.tier-qty').value);
        const discount = parseFloat(row.querySelector('.tier-discount').value);
        
        if (qty && discount) {
            tiers.push({ quantity: qty, discount: discount });
        }
    }
    
    if (tiers.length === 0) {
        showError('discount-error', '请至少配置一个阶梯折扣');
        return;
    }
    
    const discountData = {
        name,
        type,
        description,
        tiers,
        threshold_type: thresholdType || null,
        threshold_value: thresholdValue,
        is_active: isActive,
        start_time: startTime ? new Date(startTime).toISOString() : null,
        end_time: endTime ? new Date(endTime).toISOString() : null,
        products: selectedDiscountProducts.length > 0 ? selectedDiscountProducts : []
    };
    
    try {
        const url = editId ? `/api/discounts/${editId}` : '/api/discounts';
        const method = editId ? 'PUT' : 'POST';
        
        const response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(discountData)
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('discount');
            showToast(editId ? '折扣规则已更新' : '折扣规则已创建');
            loadDiscounts();
        } else {
            showError('discount-error', data.error || '保存失败');
        }
    } catch (error) {
        console.error('Save discount error:', error);
        showError('discount-error', '保存失败，请重试');
    }
}

async function loadCartDiscounts(itemIds) {
    try {
        let url = '/api/cart/discounts';
        if (itemIds && itemIds.length > 0) {
            url += '?item_ids=' + itemIds.join(',');
        }
        const response = await fetch(url);
        return await response.json();
    } catch (error) {
        console.error('Load cart discounts error:', error);
        return null;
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
                ${order.discount_amount > 0 ? `
                    <p class="discount-info">
                        原价: ¥${(order.original_price || order.total_price).toFixed(2)}
                        <span class="discount-amount">优惠: -¥${order.discount_amount.toFixed(2)}</span>
                    </p>
                ` : ''}
            </div>
            <span class="order-status status-${order.status}">${order.status === 'paid' ? '已付款' : '未付款'}</span>
            <span class="order-total">
                ${order.discount_amount > 0 ? `
                    <span class="original-price-striked">¥${(order.original_price || order.total_price).toFixed(2)}</span>
                    <span class="discounted-price">¥${order.total_price.toFixed(2)}</span>
                ` : `
                    ¥${order.total_price.toFixed(2)}
                `}
            </span>
            ${order.status === 'unpaid' ? `
                <div class="order-actions">
                    <button class="btn btn-primary" onclick="payOrderFromList(${order.id}, ${order.product_id}, '${order.product_name.replace(/'/g, "\\'")}', ${order.product_price}, ${order.quantity}, ${order.total_price})">去付款</button>
                </div>
            ` : ''}
        </div>
    `).join('');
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

async function updateCartSelectionSummary() {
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
    
    let discountInfo = null;
    if (currentCartTab === 'inStock' && selectedInStockItems.size > 0) {
        discountInfo = await loadCartDiscounts();
    }

    if (discountInfo && discountInfo.discount_total > 0) {
        document.getElementById('cart-total-price').innerHTML = `
            <span class="original-price-striked">¥${discountInfo.original_total.toFixed(2)}</span>
            <span class="discount-badge">-¥${discountInfo.discount_total.toFixed(2)}</span>
            <span class="discounted-price">¥${discountInfo.final_total.toFixed(2)}</span>
        `;
    } else {
        document.getElementById('cart-total-price').textContent = currentCartTab === 'inStock' ? totalPrice.toFixed(2) : '-';
    }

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
