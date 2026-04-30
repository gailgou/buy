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
        loadProductsWithPromotions();
    } else if (page === 'orders') {
        loadOrders();
    } else if (page === 'admin') {
        loadAdminProducts();
    } else if (page === 'cart') {
        loadCart();
    }
}

let activePromotions = [];
let currentCarouselIndex = 0;
let carouselInterval = null;
let promotionRules = [];
let selectedProductIds = new Set();
let allProductsForSelector = [];
let currentDiscountResult = null;

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('add-promotion-form').addEventListener('submit', handleAddPromotion);
});

async function loadProductsWithPromotions() {
    try {
        const response = await fetch('/api/promotions/products/with-promotions');
        const products = await response.json();
        renderProductsWithPromotions(products, 'products-grid');
        loadActivePromotions();
    } catch (error) {
        console.error('Load products error:', error);
        loadProducts();
    }
}

function renderProductsWithPromotions(products, containerId) {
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
        const hasPromotion = product.promotions && product.promotions.length > 0;
        const promotionBadge = hasPromotion ? 
            `<span class="promotion-badge">🔥 大促</span>` : '';
        
        return `
        <div class="product-card" onclick="viewProduct(${product.id})">
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22200%22/><text x=%22100%22 y=%22110%22 text-anchor=%22middle%22 fill=%22%23999%22>暂无图片</text></svg>'}" 
                 alt="${product.name}" class="product-image">
            <div class="product-content">
                <div class="product-name-wrapper">
                    ${promotionBadge}
                    <h4 class="product-name">${product.name}</h4>
                </div>
                <p class="product-price">¥${product.price.toFixed(2)}</p>
                <p class="product-stock ${product.stock <= 10 ? 'low' : ''}">
                    库存: ${product.stock} 件${product.stock <= 10 ? ' (库存紧张)' : ''}
                </p>
                ${hasPromotion ? `
                    <div class="promotion-tag">
                        🔥 ${product.promotions[0].promotion_name}
                    </div>
                ` : ''}
                <div class="product-actions">
                    <button class="btn btn-secondary" onclick="event.stopPropagation(); quickAddToCart(${product.id})">加入购物车</button>
                    <button class="btn btn-primary" onclick="event.stopPropagation(); viewProduct(${product.id})">查看详情</button>
                </div>
            </div>
        </div>
    `}).join('');
}

async function loadActivePromotions() {
    try {
        const response = await fetch('/api/promotions/active');
        activePromotions = await response.json();
        
        if (activePromotions.length > 0) {
            renderPromotionSection();
        } else {
            document.getElementById('promotion-section').style.display = 'none';
        }
    } catch (error) {
        console.error('Load promotions error:', error);
        document.getElementById('promotion-section').style.display = 'none';
    }
}

function renderPromotionSection() {
    const section = document.getElementById('promotion-section');
    const mainPromotion = activePromotions[0];
    
    document.getElementById('current-promotion-title').textContent = mainPromotion.name;
    updateCountdown(mainPromotion.end_time);
    
    const allPromotionProducts = [];
    activePromotions.forEach(promotion => {
        if (promotion.products) {
            promotion.products.forEach(product => {
                product.promotion = promotion;
                allPromotionProducts.push(product);
            });
        }
    });
    
    if (allPromotionProducts.length === 0) {
        section.style.display = 'none';
        return;
    }
    
    section.style.display = 'block';
    
    const container = document.getElementById('carousel-container');
    container.innerHTML = allPromotionProducts.map(product => `
        <div class="carousel-item" onclick="viewProduct(${product.id})">
            <div class="carousel-item-badge">🔥</div>
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 120%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22120%22/></svg>'}" 
                 alt="${product.name}">
            <div class="carousel-item-info">
                <div class="carousel-item-name">${product.name}</div>
                <div class="carousel-item-price">¥${product.price.toFixed(2)}</div>
            </div>
        </div>
    `).join('');
    
    const dotsContainer = document.getElementById('carousel-dots');
    const totalSlides = Math.ceil(allPromotionProducts.length / 4);
    dotsContainer.innerHTML = Array(totalSlides).fill(0).map((_, i) => `
        <span class="carousel-dot ${i === 0 ? 'active' : ''}" onclick="goToSlide(${i})"></span>
    `).join('');
    
    if (carouselInterval) {
        clearInterval(carouselInterval);
    }
    
    const scrollInterval = mainPromotion.scroll_interval || 3000;
    carouselInterval = setInterval(() => {
        nextPromotionSlide();
    }, scrollInterval);
    
    currentCarouselIndex = 0;
}

function updateCountdown(endTime) {
    const countdownEl = document.getElementById('promotion-countdown');
    
    function update() {
        const now = new Date().getTime();
        const end = new Date(endTime).getTime();
        const diff = end - now;
        
        if (diff <= 0) {
            countdownEl.textContent = '活动已结束';
            return;
        }
        
        const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((diff % (1000 * 60)) / 1000);
        
        countdownEl.textContent = `距结束 ${hours}时${minutes}分${seconds}秒`;
    }
    
    update();
    setInterval(update, 1000);
}

function nextPromotionSlide() {
    const container = document.getElementById('carousel-container');
    const items = container.querySelectorAll('.carousel-item');
    const totalItems = items.length;
    const itemsPerView = 4;
    const maxIndex = Math.ceil(totalItems / itemsPerView) - 1;
    
    currentCarouselIndex = currentCarouselIndex >= maxIndex ? 0 : currentCarouselIndex + 1;
    updateCarouselPosition();
}

function prevPromotionSlide() {
    const container = document.getElementById('carousel-container');
    const items = container.querySelectorAll('.carousel-item');
    const totalItems = items.length;
    const itemsPerView = 4;
    const maxIndex = Math.ceil(totalItems / itemsPerView) - 1;
    
    currentCarouselIndex = currentCarouselIndex <= 0 ? maxIndex : currentCarouselIndex - 1;
    updateCarouselPosition();
}

function goToSlide(index) {
    currentCarouselIndex = index;
    updateCarouselPosition();
}

function updateCarouselPosition() {
    const container = document.getElementById('carousel-container');
    const itemsPerView = 4;
    const itemWidth = 215;
    
    container.style.transform = `translateX(-${currentCarouselIndex * itemWidth * itemsPerView}px)`;
    
    const dots = document.querySelectorAll('.carousel-dot');
    dots.forEach((dot, i) => {
        dot.classList.toggle('active', i === currentCarouselIndex);
    });
}

function switchAdminTab(tab) {
    document.querySelectorAll('.admin-tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.admin-section').forEach(sec => sec.style.display = 'none');
    
    event.target.classList.add('active');
    document.getElementById(`admin-${tab}-section`).style.display = 'block';
    
    if (tab === 'promotions') {
        loadPromotions();
    }
}

async function loadPromotions() {
    try {
        const response = await fetch('/api/promotions');
        const promotions = await response.json();
        renderPromotionsList(promotions);
    } catch (error) {
        console.error('Load promotions error:', error);
        showToast('加载活动列表失败');
    }
}

function renderPromotionsList(promotions) {
    const container = document.getElementById('promotions-list');
    
    if (promotions.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎉</div>
                <p>暂无大促活动</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = promotions.map(promotion => {
        const isActive = promotion.status === 1;
        
        return `
        <div class="promotion-card">
            <div class="promotion-card-header">
                <h3 class="promotion-card-title">${promotion.name}</h3>
                <span class="promotion-card-status ${isActive ? 'active' : 'inactive'}">
                    ${isActive ? '已启用' : '已禁用'}
                </span>
            </div>
            <div class="promotion-card-info">
                <span>📅 ${formatDateTime(promotion.start_time)} - ${formatDateTime(promotion.end_time)}</span>
                <span>📦 ${promotion.products ? promotion.products.length : 0} 件商品</span>
                <span>📋 ${promotion.rules ? promotion.rules.length : 0} 条规则</span>
            </div>
            ${promotion.rules && promotion.rules.length > 0 ? `
            <div class="promotion-card-rules">
                <h4>优惠规则</h4>
                ${promotion.rules.map(rule => `
                    <div class="rule-item">
                        <span class="rule-type">${getRuleTypeLabel(rule.rule_type)}</span>
                        <span>${getRuleDescription(rule)}</span>
                        ${rule.can_stack ? '<span style="color:#27ae60;font-size:12px;">可叠加</span>' : ''}
                    </div>
                `).join('')}
            </div>
            ` : ''}
            <div class="promotion-card-actions">
                <button class="btn btn-secondary" onclick="editPromotion(${promotion.id})">编辑</button>
                <button class="btn btn-danger" onclick="deletePromotion(${promotion.id})">删除</button>
            </div>
        </div>
    `}).join('');
}

function formatDateTime(dt) {
    if (!dt) return '-';
    const date = new Date(dt);
    return date.toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function getRuleTypeLabel(type) {
    const labels = {
        'single_discount': '单品折扣',
        'multi_buy': '多件满减',
        'full_reduction': '满额减免'
    };
    return labels[type] || type;
}

function getRuleDescription(rule) {
    if (rule.rule_type === 'single_discount') {
        if (rule.discount_type === 'percentage') {
            return `打${rule.discount_value}折`;
        } else {
            return `减¥${rule.discount_value}`;
        }
    } else if (rule.rule_type === 'multi_buy') {
        if (rule.discount_type === 'percentage') {
            return `满${rule.min_quantity}件打${rule.discount_value}折`;
        } else {
            return `满${rule.min_quantity}件减¥${rule.discount_value}`;
        }
    } else if (rule.rule_type === 'full_reduction') {
        if (rule.discount_type === 'percentage') {
            return `满¥${rule.min_amount}打${rule.discount_value}折`;
        } else {
            return `满¥${rule.min_amount}减¥${rule.discount_value}`;
        }
    }
    return '';
}

function clearPromotionForm() {
    document.getElementById('edit-promotion-id').value = '';
    document.getElementById('add-promotion-title').textContent = '创建大促活动';
    document.getElementById('promotion-name').value = '';
    document.getElementById('promotion-description').value = '';
    document.getElementById('promotion-start').value = '';
    document.getElementById('promotion-end').value = '';
    document.getElementById('promotion-scroll-interval').value = '3000';
    document.getElementById('promotion-status').value = '1';
    
    promotionRules = [];
    selectedProductIds.clear();
    renderRulesList();
    renderSelectedProductsPreview();
}

function addPromotionRule() {
    const newRule = {
        id: Date.now(),
        rule_type: 'single_discount',
        discount_type: 'percentage',
        discount_value: 90,
        min_quantity: 1,
        min_amount: 0,
        priority: 0,
        can_stack: false
    };
    promotionRules.push(newRule);
    renderRulesList();
}

function removePromotionRule(id) {
    promotionRules = promotionRules.filter(r => r.id !== id);
    renderRulesList();
}

function updateRuleField(id, field, value) {
    const rule = promotionRules.find(r => r.id === id);
    if (rule) {
        if (field === 'can_stack') {
            rule[field] = value === 'true';
        } else if (field === 'discount_value' || field === 'min_quantity' || field === 'min_amount' || field === 'priority') {
            rule[field] = parseFloat(value);
        } else {
            rule[field] = value;
        }
    }
}

function renderRulesList() {
    const container = document.getElementById('promotion-rules-container');
    
    if (promotionRules.length === 0) {
        container.innerHTML = '<p class="empty-rules-hint">暂无规则，点击下方按钮添加</p>';
        return;
    }
    
    container.innerHTML = promotionRules.map((rule, index) => `
        <div class="rule-form">
            <div class="rule-form-header">
                <span class="rule-form-title">规则 ${index + 1}</span>
                <button type="button" class="remove-rule-btn" onclick="removePromotionRule(${rule.id})">&times;</button>
            </div>
            <div class="rule-form-row">
                <div class="form-group" style="margin:0;padding:0;">
                    <label style="font-size:12px;">规则类型</label>
                    <select onchange="updateRuleField(${rule.id}, 'rule_type', this.value)" style="padding:8px;font-size:13px;">
                        <option value="single_discount" ${rule.rule_type === 'single_discount' ? 'selected' : ''}>单品折扣</option>
                        <option value="multi_buy" ${rule.rule_type === 'multi_buy' ? 'selected' : ''}>多件满减</option>
                        <option value="full_reduction" ${rule.rule_type === 'full_reduction' ? 'selected' : ''}>满额减免</option>
                    </select>
                </div>
                <div class="form-group" style="margin:0;padding:0;">
                    <label style="font-size:12px;">折扣类型</label>
                    <select onchange="updateRuleField(${rule.id}, 'discount_type', this.value)" style="padding:8px;font-size:13px;">
                        <option value="percentage" ${rule.discount_type === 'percentage' ? 'selected' : ''}>百分比折扣</option>
                        <option value="fixed" ${rule.discount_type === 'fixed' ? 'selected' : ''}>固定金额</option>
                    </select>
                </div>
                <div class="form-group" style="margin:0;padding:0;">
                    <label style="font-size:12px;">${rule.discount_type === 'percentage' ? '折扣值(如90=9折)' : '减免金额'}</label>
                    <input type="number" value="${rule.discount_value}" onchange="updateRuleField(${rule.id}, 'discount_value', this.value)" style="padding:8px;font-size:13px;">
                </div>
            </div>
            ${rule.rule_type === 'multi_buy' ? `
            <div class="rule-form-row" style="margin-top:8px;">
                <div class="form-group" style="margin:0;padding:0;">
                    <label style="font-size:12px;">最低购买数量</label>
                    <input type="number" min="1" value="${rule.min_quantity}" onchange="updateRuleField(${rule.id}, 'min_quantity', this.value)" style="padding:8px;font-size:13px;">
                </div>
            </div>
            ` : ''}
            ${rule.rule_type === 'full_reduction' ? `
            <div class="rule-form-row" style="margin-top:8px;">
                <div class="form-group" style="margin:0;padding:0;">
                    <label style="font-size:12px;">最低消费金额</label>
                    <input type="number" min="0" step="0.01" value="${rule.min_amount}" onchange="updateRuleField(${rule.id}, 'min_amount', this.value)" style="padding:8px;font-size:13px;">
                </div>
            </div>
            ` : ''}
            <div class="rule-form-row" style="margin-top:8px;">
                <div class="form-group" style="margin:0;padding:0;">
                    <label style="font-size:12px;">优先级(越大越优先)</label>
                    <input type="number" value="${rule.priority}" onchange="updateRuleField(${rule.id}, 'priority', this.value)" style="padding:8px;font-size:13px;">
                </div>
                <div class="form-group" style="margin:0;padding:0;">
                    <label style="font-size:12px;">是否可叠加</label>
                    <select onchange="updateRuleField(${rule.id}, 'can_stack', this.value)" style="padding:8px;font-size:13px;">
                        <option value="false" ${!rule.can_stack ? 'selected' : ''}>否</option>
                        <option value="true" ${rule.can_stack ? 'selected' : ''}>是</option>
                    </select>
                </div>
            </div>
        </div>
    `).join('');
}

async function toggleProductSelector() {
    const selector = document.getElementById('product-selector');
    
    if (selector.style.display === 'none') {
        selector.style.display = 'flex';
        await loadAllProductsForSelector();
    } else {
        selector.style.display = 'none';
    }
}

async function loadAllProductsForSelector() {
    try {
        const response = await fetch('/api/products');
        allProductsForSelector = await response.json();
        renderProductSelectorList(allProductsForSelector);
    } catch (error) {
        console.error('Load products error:', error);
    }
}

function searchProductsForPromotion() {
    const query = document.getElementById('product-search').value.toLowerCase();
    const filtered = allProductsForSelector.filter(p => 
        p.name.toLowerCase().includes(query)
    );
    renderProductSelectorList(filtered);
}

function renderProductSelectorList(products) {
    const container = document.getElementById('product-selector-list');
    
    container.innerHTML = products.map(product => `
        <div class="product-selector-item" onclick="toggleProductSelection(${product.id})">
            <label class="checkbox-label">
                <input type="checkbox" ${selectedProductIds.has(product.id) ? 'checked' : ''}>
            </label>
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 50 50%22><rect fill=%22%23f0f0f0%22 width=%2250%22 height=%2250%22/></svg>'}" 
                 alt="${product.name}">
            <div class="product-selector-item-info">
                <div class="product-selector-item-name">${product.name}</div>
                <div class="product-selector-item-price">¥${product.price.toFixed(2)}</div>
            </div>
        </div>
    `).join('');
    
    updateSelectedProductsCount();
}

function toggleProductSelection(productId) {
    if (selectedProductIds.has(productId)) {
        selectedProductIds.delete(productId);
    } else {
        selectedProductIds.add(productId);
    }
    renderProductSelectorList(allProductsForSelector);
}

function toggleSelectAllProducts() {
    const selectAll = document.getElementById('select-all-products').checked;
    
    if (selectAll) {
        allProductsForSelector.forEach(p => selectedProductIds.add(p.id));
    } else {
        selectedProductIds.clear();
    }
    
    renderProductSelectorList(allProductsForSelector);
}

function updateSelectedProductsCount() {
    document.getElementById('selected-products-count').textContent = `已选: ${selectedProductIds.size}`;
}

function confirmProductSelection() {
    document.getElementById('product-selector').style.display = 'none';
    renderSelectedProductsPreview();
}

function renderSelectedProductsPreview() {
    const container = document.getElementById('selected-products-preview');
    
    if (selectedProductIds.size === 0) {
        container.innerHTML = '';
        return;
    }
    
    const selectedProducts = allProductsForSelector.filter(p => selectedProductIds.has(p.id));
    
    container.innerHTML = selectedProducts.map(product => `
        <span class="selected-product-tag">
            ${product.name}
            <button type="button" onclick="removeSelectedProduct(${product.id})">&times;</button>
        </span>
    `).join('');
}

function removeSelectedProduct(productId) {
    selectedProductIds.delete(productId);
    renderSelectedProductsPreview();
}

async function handleAddPromotion(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-promotion-id').value;
    const name = document.getElementById('promotion-name').value;
    const description = document.getElementById('promotion-description').value;
    const start_time = document.getElementById('promotion-start').value;
    const end_time = document.getElementById('promotion-end').value;
    const scroll_interval = parseInt(document.getElementById('promotion-scroll-interval').value) || 3000;
    const status = parseInt(document.getElementById('promotion-status').value);
    
    if (!name || !start_time || !end_time) {
        showError('promotion-error', '活动名称和时间是必填项');
        return;
    }
    
    const rulesToSave = promotionRules.map(r => ({
        rule_type: r.rule_type,
        discount_type: r.discount_type,
        discount_value: r.discount_value,
        min_quantity: r.min_quantity,
        min_amount: r.min_amount,
        priority: r.priority,
        can_stack: r.can_stack
    }));
    
    const data = {
        name,
        description,
        start_time: new Date(start_time).toISOString(),
        end_time: new Date(end_time).toISOString(),
        scroll_interval,
        status,
        rules: rulesToSave,
        product_ids: Array.from(selectedProductIds)
    };
    
    try {
        const url = editId ? `/api/promotions/${editId}` : '/api/promotions';
        const method = editId ? 'PUT' : 'POST';
        
        const response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        
        const result = await response.json();
        
        if (response.ok) {
            hideModal('add-promotion');
            clearPromotionForm();
            loadPromotions();
            showToast(editId ? '活动更新成功！' : '活动创建成功！');
        } else {
            showError('promotion-error', result.error);
        }
    } catch (error) {
        showError('promotion-error', '操作失败，请重试');
    }
}

async function editPromotion(promotionId) {
    try {
        const response = await fetch(`/api/promotions/${promotionId}`);
        const promotion = await response.json();
        
        document.getElementById('edit-promotion-id').value = promotion.id;
        document.getElementById('add-promotion-title').textContent = '编辑大促活动';
        document.getElementById('promotion-name').value = promotion.name;
        document.getElementById('promotion-description').value = promotion.description || '';
        
        if (promotion.start_time) {
            const startDate = new Date(promotion.start_time);
            document.getElementById('promotion-start').value = startDate.toISOString().slice(0, 16);
        }
        if (promotion.end_time) {
            const endDate = new Date(promotion.end_time);
            document.getElementById('promotion-end').value = endDate.toISOString().slice(0, 16);
        }
        
        document.getElementById('promotion-scroll-interval').value = promotion.scroll_interval || 3000;
        document.getElementById('promotion-status').value = promotion.status;
        
        promotionRules = promotion.rules ? promotion.rules.map((r, i) => ({
            ...r,
            id: Date.now() + i
        })) : [];
        
        selectedProductIds = new Set(promotion.products ? promotion.products.map(p => p.id) : []);
        
        await loadAllProductsForSelector();
        renderRulesList();
        renderSelectedProductsPreview();
        
        showModal('add-promotion');
    } catch (error) {
        console.error('Edit promotion error:', error);
        showToast('加载活动信息失败');
    }
}

async function deletePromotion(promotionId) {
    if (!confirm('确定要删除这个活动吗？')) return;
    
    try {
        const response = await fetch(`/api/promotions/${promotionId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadPromotions();
            showToast('活动已删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function calculateCartDiscount() {
    const inStockItems = cartData.inStock || [];
    const selectedInStock = inStockItems.filter(item => selectedInStockItems.has(item.id));
    
    if (selectedInStock.length === 0) {
        return null;
    }
    
    const itemsToCalculate = selectedInStock.map(item => ({
        product_id: item.product_id,
        quantity: item.quantity,
        price: item.price
    }));
    
    try {
        const response = await fetch('/api/promotions/calculate-discount', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: itemsToCalculate })
        });
        
        if (response.ok) {
            currentDiscountResult = await response.json();
            return currentDiscountResult;
        }
    } catch (error) {
        console.error('Calculate discount error:', error);
    }
    
    return null;
}

function getDiscountInfoForProduct(productId, discountResult) {
    if (!discountResult || !discountResult.details) return null;
    return discountResult.details.find(d => d.product_id === productId);
}

async function renderCartWithDiscounts() {
    const discountResult = await calculateCartDiscount();
    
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
        instockContainer.innerHTML = cartData.inStock.map(item => {
            const discountInfo = getDiscountInfoForProduct(item.product_id, discountResult);
            const hasPromotion = discountInfo && discountInfo.applied_rules.length > 0;
            
            return `
            <div class="cart-item" data-id="${item.id}" data-type="instock">
                <label class="checkbox-label cart-item-checkbox">
                    <input type="checkbox" class="cart-item-select" data-id="${item.id}" onchange="toggleCartItemSelection(${item.id}, 'instock')" ${selectedInStockItems.has(item.id) ? 'checked' : ''}>
                </label>
                <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                     alt="${item.name}" class="cart-item-image">
                <div class="cart-item-info">
                    <h4 class="cart-item-name" onclick="viewProduct(${item.product_id})">${item.name}</h4>
                    <p class="cart-item-price">¥${item.price.toFixed(2)}</p>
                    ${hasPromotion ? `
                        <div class="cart-item-promotions">
                            ${discountInfo.applied_rules.map(rule => `
                                <span class="cart-promotion-tag">🔥 ${rule.promotion_name || '优惠'} -¥${rule.discount_amount.toFixed(2)}</span>
                            `).join('')}
                        </div>
                    ` : ''}
                    <div class="cart-item-quantity">
                        <button class="qty-btn" onclick="updateCartQuantity(${item.id}, ${item.quantity - 1}, ${item.stock})">-</button>
                        <input type="number" class="qty-input" value="${item.quantity}" min="1" max="${item.stock}" 
                               onchange="updateCartQuantity(${item.id}, parseInt(this.value), ${item.stock})">
                        <button class="qty-btn" onclick="updateCartQuantity(${item.id}, ${item.quantity + 1}, ${item.stock})">+</button>
                    </div>
                </div>
                <div class="cart-item-actions">
                    <p class="cart-item-subtotal">
                        ${hasPromotion && discountInfo ? `
                            <span style="text-decoration:line-through;color:#999;font-size:14px;">¥${(item.price * item.quantity).toFixed(2)}</span>
                            <span style="color:#e74c3c;">¥${discountInfo.final_total.toFixed(2)}</span>
                        ` : `
                            ¥${(item.price * item.quantity).toFixed(2)}
                        `}
                    </p>
                    <button class="btn btn-danger btn-small" onclick="removeFromCart(${item.id}, 'instock')">删除</button>
                </div>
            </div>
        `}).join('');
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

    const discountResult = await calculateCartDiscount();
    
    let totalPrice = 0;
    let finalPrice = 0;
    const itemIds = [];
    const details = [];

    selectedInStock.forEach(item => {
        const itemTotal = item.price * item.quantity;
        totalPrice += itemTotal;
        itemIds.push(item.id);
        
        const discountInfo = getDiscountInfoForProduct(item.product_id, discountResult);
        const itemFinal = discountInfo ? discountInfo.final_total : itemTotal;
        finalPrice += itemFinal;
        
        details.push({
            name: item.name,
            image: item.image,
            price: item.price,
            quantity: item.quantity,
            total: itemTotal,
            final_total: itemFinal,
            discount_info: discountInfo
        });
    });

    pendingCartCheckout = { itemIds, totalPrice, finalPrice, details, discountResult };

    document.getElementById('cart-checkout-items').innerHTML = details.map(item => `
        <div class="checkout-item">
            <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" alt="${item.name}">
            <div class="checkout-info">
                <h4>${item.name}</h4>
                <p>单价: ¥${item.price.toFixed(2)}</p>
                <p>数量: ${item.quantity} 件</p>
                ${item.discount_info && item.discount_info.applied_rules.length > 0 ? `
                    <div class="discount-detail">
                        ${item.discount_info.applied_rules.map(rule => `
                            <div class="discount-detail-item">
                                <span>🔥 ${rule.promotion_name || '优惠'}</span>
                                <span>-¥${rule.discount_amount.toFixed(2)}</span>
                            </div>
                        `).join('')}
                    </div>
                ` : ''}
                <p style="font-weight: 600; color: #e74c3c;">
                    ${item.final_total < item.total ? `
                        <span style="text-decoration:line-through;color:#999;font-size:13px;">¥${item.total.toFixed(2)}</span>
                        小计: ¥${item.final_total.toFixed(2)}
                    ` : `
                        小计: ¥${item.total.toFixed(2)}
                    `}
                </p>
            </div>
        </div>
    `).join('');

    const hasDiscount = discountResult && discountResult.discount_total > 0;
    
    const checkoutSummary = document.querySelector('#cart-checkout-modal .checkout-summary');
    if (hasDiscount) {
        checkoutSummary.innerHTML = `
            <div class="discount-summary">
                <div class="discount-summary-row">
                    <span>商品原价</span>
                    <span>¥${totalPrice.toFixed(2)}</span>
                </div>
                <div class="discount-summary-row">
                    <span>优惠减免</span>
                    <span>-¥${discountResult.discount_total.toFixed(2)}</span>
                </div>
                <div class="discount-summary-row">
                    <span>实付金额</span>
                    <span>¥${finalPrice.toFixed(2)}</span>
                </div>
            </div>
            <div class="summary-row">
                <span>当前余额</span>
                <span>¥${currentUser.balance.toFixed(2)}</span>
            </div>
        `;
    } else {
        checkoutSummary.innerHTML = `
            <div class="summary-row total-row">
                <span>商品总价</span>
                <span>¥${totalPrice.toFixed(2)}</span>
            </div>
            <div class="summary-row">
                <span>当前余额</span>
                <span>¥${currentUser.balance.toFixed(2)}</span>
            </div>
        `;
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

    showModal('cart-checkout');
}

function renderCart() {
    renderCartWithDiscounts();
}
