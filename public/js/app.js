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

let categoriesData = { flat: [], tree: [] };
let currentCategoryId = null;
let includeSubcategories = false;
let selectedCategoryForDelete = null;
let selectedAssociationCategory = null;
let selectedUnassociatedProducts = new Set();
let selectedAssociatedProducts = new Set();
let adminCategoryFilter = { search: '', visibility: '' };

function setupEventListeners() {
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('recharge-form').addEventListener('submit', handleRecharge);
    document.getElementById('add-product-form').addEventListener('submit', handleAddProduct);
    document.getElementById('add-category-form').addEventListener('submit', handleAddCategory);
}

function showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
    document.getElementById(`${page}-page`).style.display = 'block';
    
    if (page === 'shop') {
        loadCategoriesForShop();
        loadProducts();
    } else if (page === 'orders') {
        loadOrders();
    } else if (page === 'admin') {
        loadAdminProducts();
        loadCategoriesForAdmin();
        switchAdminTab('products');
    } else if (page === 'cart') {
        loadCart();
    }
}

async function loadCategoriesForShop() {
    try {
        const response = await fetch('/api/categories?is_visible=true');
        if (response.ok) {
            categoriesData = await response.json();
            renderShopCategoryTree();
        }
    } catch (error) {
        console.error('Load categories error:', error);
    }
}

async function loadCategoriesForAdmin() {
    try {
        const response = await fetch('/api/categories');
        if (response.ok) {
            categoriesData = await response.json();
            renderAdminCategoryList();
            populateParentCategorySelect();
        }
    } catch (error) {
        console.error('Load admin categories error:', error);
    }
}

function renderShopCategoryTree() {
    const container = document.getElementById('category-tree');
    if (!categoriesData.tree || categoriesData.tree.length === 0) {
        container.innerHTML = '<p class="empty-category-notice">暂无分类</p>';
        return;
    }

    const renderTree = (items, level = 0) => {
        return items.map(item => {
            const hasChildren = item.children && item.children.length > 0;
            const isActive = currentCategoryId === item.id;
            const marginLeft = level * 20;
            const productCount = item.total_product_count !== undefined ? item.total_product_count : (item.product_count || 0);
            
            return `
                <div class="category-item ${isActive ? 'active' : ''}" 
                     style="padding-left: ${marginLeft}px;"
                     onclick="selectCategory(${item.id})">
                    <span class="category-toggle" onclick="event.stopPropagation(); toggleCategoryExpand(this, ${item.id})">
                        ${hasChildren ? '▼' : ''}
                    </span>
                    <span class="category-name">${item.name}</span>
                    <span class="category-count">(${productCount})</span>
                </div>
                ${hasChildren ? `<div class="category-children" id="category-children-${item.id}">${renderTree(item.children, level + 1)}</div>` : ''}
            `;
        }).join('');
    };

    const allCategoryHtml = `
        <div class="category-item ${currentCategoryId === null ? 'active' : ''}" onclick="selectCategory(null)">
            <span class="category-toggle"></span>
            <span class="category-name">全部商品</span>
        </div>
    `;

    container.innerHTML = allCategoryHtml + renderTree(categoriesData.tree);
}

function selectCategory(categoryId) {
    currentCategoryId = categoryId;
    renderShopCategoryTree();
    
    const titleElement = document.getElementById('current-category-title');
    if (categoryId === null) {
        titleElement.textContent = '全部商品';
    } else {
        const category = categoriesData.flat.find(c => c.id === categoryId);
        titleElement.textContent = category ? category.name : '商品列表';
    }
    
    loadProducts();
}

function toggleCategoryExpand(element, categoryId) {
    const childrenContainer = document.getElementById(`category-children-${categoryId}`);
    if (childrenContainer) {
        if (childrenContainer.style.display === 'none') {
            childrenContainer.style.display = 'block';
            element.textContent = '▼';
        } else {
            childrenContainer.style.display = 'none';
            element.textContent = '▶';
        }
    }
}

async function loadProducts() {
    try {
        let url = '/api/products';
        const params = new URLSearchParams();
        
        if (currentCategoryId !== null) {
            params.append('category_id', currentCategoryId);
            if (includeSubcategories) {
                params.append('include_subcategories', 'true');
            }
        }
        
        if (params.toString()) {
            url += '?' + params.toString();
        }
        
        const response = await fetch(url);
        const products = await response.json();
        renderProducts(products, 'products-grid', false);
    } catch (error) {
        console.error('Load products error:', error);
    }
}

function toggleIncludeSubcategories() {
    includeSubcategories = document.getElementById('include-subcategories').checked;
    if (currentCategoryId !== null) {
        loadProducts();
    }
}

function resetCategoryFilter() {
    currentCategoryId = null;
    includeSubcategories = false;
    document.getElementById('include-subcategories').checked = false;
    document.getElementById('current-category-title').textContent = '全部商品';
    renderShopCategoryTree();
    loadProducts();
}

function searchCategories(keyword) {
    if (!keyword.trim()) {
        renderShopCategoryTree();
        return;
    }

    const container = document.getElementById('category-tree');
    const keywordLower = keyword.toLowerCase();
    
    const filtered = categoriesData.flat.filter(c => 
        c.name.toLowerCase().includes(keywordLower)
    );

    if (filtered.length === 0) {
        container.innerHTML = '<p class="empty-category-notice">未找到匹配的分类</p>';
        return;
    }

    container.innerHTML = `
        <div class="category-item ${currentCategoryId === null ? 'active' : ''}" onclick="selectCategory(null)">
            <span class="category-toggle"></span>
            <span class="category-name">全部商品</span>
        </div>
        ${filtered.map(item => `
            <div class="category-item ${currentCategoryId === item.id ? 'active' : ''}"
                 onclick="selectCategory(${item.id})">
                <span class="category-toggle"></span>
                <span class="category-name">${item.name}</span>
                <span class="category-count">(${item.product_count || 0})</span>
            </div>
        `).join('')}
    `;
}

function switchAdminTab(tab) {
    document.querySelectorAll('.admin-tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelector(`.admin-tab-btn[onclick="switchAdminTab('${tab}')"]`).classList.add('active');

    document.querySelectorAll('.admin-section').forEach(section => section.style.display = 'none');
    document.getElementById(`admin-${tab}-section`).style.display = 'block';

    if (tab === 'categories') {
        loadCategoriesForAdmin();
    } else if (tab === 'associations') {
        loadAssociationData();
    }
}

function renderAdminCategoryList() {
    const container = document.getElementById('admin-category-list');
    
    let filteredTree = categoriesData.tree;
    
    if (adminCategoryFilter.search) {
        const keyword = adminCategoryFilter.search.toLowerCase();
        const matchedIds = new Set();
        
        categoriesData.flat.forEach(c => {
            if (c.name.toLowerCase().includes(keyword)) {
                matchedIds.add(c.id);
                const addParentIds = (id) => {
                    const category = categoriesData.flat.find(c => c.id === id);
                    if (category && category.parent_id > 0) {
                        matchedIds.add(category.parent_id);
                        addParentIds(category.parent_id);
                    }
                };
                addParentIds(c.id);
            }
        });
        
        if (matchedIds.size === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <div class="icon">📁</div>
                    <p>未找到匹配的分类</p>
                </div>
            `;
            return;
        }
        
        const filteredFlat = categoriesData.flat.filter(c => matchedIds.has(c.id));
        
        const buildFilteredTree = (items, parentId = 0) => {
            const result = [];
            for (const item of items) {
                if (item.parent_id === parentId) {
                    const children = buildFilteredTree(items, item.id);
                    if (children.length > 0) {
                        item = { ...item, children };
                    }
                    result.push(item);
                }
            }
            return result;
        };
        
        filteredTree = buildFilteredTree(filteredFlat);
    }
    
    if (adminCategoryFilter.visibility !== '') {
        const isVisible = adminCategoryFilter.visibility === '1';
        const filterByVisibility = (items) => {
            const result = [];
            for (const item of items) {
                if (item.is_visible === (isVisible ? 1 : 0)) {
                    const newItem = { ...item };
                    if (item.children && item.children.length > 0) {
                        newItem.children = filterByVisibility(item.children);
                    }
                    result.push(newItem);
                }
            }
            return result;
        };
        filteredTree = filterByVisibility(filteredTree);
    }

    if (!filteredTree || filteredTree.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📁</div>
                <p>暂无分类</p>
            </div>
        `;
        return;
    }

    const renderTree = (items, level = 0) => {
        return items.map(item => {
            const hasChildren = item.children && item.children.length > 0;
            const marginLeft = level * 30;
            
            return `
                <div class="admin-category-card tree-item" 
                     data-category-id="${item.id}" 
                     data-parent-id="${item.parent_id}"
                     draggable="true"
                     style="margin-left: ${marginLeft}px;">
                    <div class="tree-drag-handle">
                        <span class="drag-icon">☰</span>
                    </div>
                    <div class="category-info">
                        <div class="category-main">
                            <span class="tree-toggle" onclick="event.stopPropagation(); toggleAdminCategoryExpand(this, ${item.id})">
                                ${hasChildren ? '▼' : ''}
                            </span>
                            <h4 class="category-name">${item.name}</h4>
                            <span class="category-badge ${item.is_visible ? 'visible' : 'hidden'}">
                                ${item.is_visible ? '显示' : '隐藏'}
                            </span>
                        </div>
                        <div class="category-meta">
                            ${item.parent_id === 0 ? '<span class="root-badge">一级分类</span>' : ''}
                            <span class="product-count-badge">
                                商品数: ${item.total_product_count || item.product_count || 0}
                                ${item.total_product_count && item.total_product_count !== item.product_count ? 
                                    `(含子分类: ${item.product_count || 0})` : ''}
                            </span>
                        </div>
                    </div>
                    <div class="category-actions">
                        <button class="btn btn-secondary btn-small" onclick="editCategory(${item.id})">编辑</button>
                        <button class="btn btn-danger btn-small" onclick="deleteCategory(${item.id}, '${item.name}', ${item.total_product_count || item.product_count || 0})">删除</button>
                    </div>
                </div>
                ${hasChildren ? `
                    <div class="tree-children" id="admin-tree-children-${item.id}">
                        ${renderTree(item.children, level + 1)}
                    </div>
                ` : ''}
            `;
        }).join('');
    };

    container.innerHTML = `
        <div class="tree-container" id="admin-category-tree">
            ${renderTree(filteredTree)}
        </div>
    `;

    setupDragAndDrop();
}

function toggleAdminCategoryExpand(element, categoryId) {
    const childrenContainer = document.getElementById(`admin-tree-children-${categoryId}`);
    if (childrenContainer) {
        if (childrenContainer.style.display === 'none') {
            childrenContainer.style.display = 'block';
            element.textContent = '▼';
        } else {
            childrenContainer.style.display = 'none';
            element.textContent = '▶';
        }
    }
}

function populateParentCategorySelect() {
    const select = document.getElementById('category-parent-id');
    const currentEditId = document.getElementById('edit-category-id').value;
    
    select.innerHTML = '<option value="0">无（一级分类）</option>';
    
    const addOptions = (items, level = 0) => {
        items.forEach(item => {
            if (currentEditId && item.id === parseInt(currentEditId)) {
                return;
            }
            const prefix = '　'.repeat(level) + (level > 0 ? '├ ' : '');
            select.innerHTML += `<option value="${item.id}">${prefix}${item.name}</option>`;
            if (item.children && item.children.length > 0) {
                addOptions(item.children, level + 1);
            }
        });
    };
    
    addOptions(categoriesData.tree);
}

function filterAdminCategories(keyword) {
    adminCategoryFilter.search = keyword;
    renderAdminCategoryList();
}

function filterAdminCategoriesByVisibility(visibility) {
    adminCategoryFilter.visibility = visibility;
    renderAdminCategoryList();
}

function clearCategoryForm() {
    document.getElementById('edit-category-id').value = '';
    document.getElementById('category-name').value = '';
    document.getElementById('category-is-visible').value = '1';
    document.getElementById('add-category-title').textContent = '新建分类';
    populateParentCategorySelect();
    document.getElementById('category-parent-id').value = '0';
}

async function editCategory(categoryId) {
    clearCategoryForm();
    
    try {
        const response = await fetch(`/api/categories/${categoryId}`);
        if (response.ok) {
            const category = await response.json();
            document.getElementById('edit-category-id').value = category.id;
            document.getElementById('category-name').value = category.name;
            document.getElementById('category-is-visible').value = category.is_visible ? '1' : '0';
            document.getElementById('add-category-title').textContent = '编辑分类';
            
            populateParentCategorySelect();
            document.getElementById('category-parent-id').value = category.parent_id;
            
            showModal('add-category');
        }
    } catch (error) {
        showToast('加载分类信息失败');
    }
}

async function handleAddCategory(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-category-id').value;
    const name = document.getElementById('category-name').value.trim();
    const parentId = parseInt(document.getElementById('category-parent-id').value) || 0;
    const isVisible = document.getElementById('category-is-visible').value === '1';

    if (!name) {
        showError('category-error', '分类名称不能为空');
        return;
    }

    try {
        const url = editId ? `/api/categories/${editId}` : '/api/categories';
        const method = editId ? 'PUT' : 'POST';
        
        const body = {
            parent_id: parentId,
            name: name,
            is_visible: isVisible
        };
        
        const response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('add-category');
            clearCategoryForm();
            await loadCategoriesForAdmin();
            await loadCategoriesForShop();
            showToast(editId ? '分类更新成功！' : '分类创建成功！');
        } else {
            showError('category-error', data.error);
        }
    } catch (error) {
        showError('category-error', '操作失败，请重试');
    }
}

function deleteCategory(categoryId, categoryName, productCount) {
    selectedCategoryForDelete = { id: categoryId, name: categoryName };
    
    let message = `确定要删除分类「${categoryName}」吗？`;
    if (productCount > 0) {
        message += `<br><br><strong>注意：</strong>该分类下有 ${productCount} 个商品，删除后这些商品将不再关联此分类。`;
    }
    
    document.getElementById('delete-category-message').innerHTML = message;
    showModal('confirm-delete-category');
}

async function confirmDeleteCategory() {
    if (!selectedCategoryForDelete) return;
    
    try {
        const response = await fetch(`/api/categories/${selectedCategoryForDelete.id}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            hideModal('confirm-delete-category');
            selectedCategoryForDelete = null;
            await loadCategoriesForAdmin();
            await loadCategoriesForShop();
            showToast('分类删除成功！');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function loadAssociationData() {
    await loadCategoriesForAdmin();
    renderAssociationCategorySelector();
}

function renderAssociationCategorySelector() {
    const container = document.getElementById('association-category-selector');
    
    if (!categoriesData.tree || categoriesData.tree.length === 0) {
        container.innerHTML = '<p class="empty-category-notice">暂无分类</p>';
        return;
    }

    const renderTree = (items, level = 0) => {
        return items.map(item => {
            const hasChildren = item.children && item.children.length > 0;
            const isSelected = selectedAssociationCategory === item.id;
            const marginLeft = level * 15;
            
            return `
                <div class="association-category-item ${isSelected ? 'selected' : ''}" 
                     style="padding-left: ${marginLeft}px;"
                     onclick="selectAssociationCategory(${item.id})">
                    <span class="category-name">${item.name}</span>
                    <span class="category-count">(${item.product_count || 0})</span>
                </div>
                ${hasChildren ? renderTree(item.children, level + 1) : ''}
            `;
        }).join('');
    };

    container.innerHTML = renderTree(categoriesData.tree);
}

async function selectAssociationCategory(categoryId) {
    selectedAssociationCategory = categoryId;
    selectedUnassociatedProducts.clear();
    selectedAssociatedProducts.clear();
    renderAssociationCategorySelector();
    
    await loadAssociationProducts();
}

async function loadAssociationProducts() {
    if (!selectedAssociationCategory) return;
    
    try {
        const [allProductsResponse, associatedResponse] = await Promise.all([
            fetch('/api/products'),
            fetch(`/api/categories/${selectedAssociationCategory}/products`)
        ]);
        
        const allProducts = await allProductsResponse.json();
        const associatedProducts = await associatedResponse.json();
        
        const associatedIds = new Set(associatedProducts.map(p => p.id));
        
        const unassociatedProducts = allProducts.filter(p => !associatedIds.has(p.id));
        
        renderProductList('unassociated-products-list', unassociatedProducts, 'unassociated');
        renderProductList('associated-products-list', associatedProducts, 'associated');
        
    } catch (error) {
        console.error('Load association products error:', error);
    }
}

function renderProductList(containerId, products, type) {
    const container = document.getElementById(containerId);
    
    if (products.length === 0) {
        container.innerHTML = '<p class="empty-category-notice">暂无商品</p>';
        return;
    }

    const selectedSet = type === 'unassociated' ? selectedUnassociatedProducts : selectedAssociatedProducts;

    container.innerHTML = products.map(product => `
        <div class="association-product-item ${selectedSet.has(product.id) ? 'selected' : ''}">
            <label class="checkbox-label">
                <input type="checkbox" 
                       ${selectedSet.has(product.id) ? 'checked' : ''}
                       onchange="toggleProductSelection(${product.id}, '${type}')">
            </label>
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><rect fill=%22%23f0f0f0%22 width=%2240%22 height=%2240%22/></svg>'}" 
                 alt="${product.name}" class="product-thumbnail">
            <div class="product-info-mini">
                <span class="product-name-mini">${product.name}</span>
                <span class="product-price-mini">¥${product.price.toFixed(2)}</span>
            </div>
            ${type === 'associated' ? `
                <button class="btn btn-danger btn-tiny" 
                        onclick="event.stopPropagation(); removeSingleAssociation(${product.id})">
                    移除
                </button>
            ` : `
                <button class="btn btn-primary btn-tiny" 
                        onclick="event.stopPropagation(); associateSingleProduct(${product.id})">
                    关联
                </button>
            `}
        </div>
    `).join('');
}

function toggleProductSelection(productId, type) {
    const selectedSet = type === 'unassociated' ? selectedUnassociatedProducts : selectedAssociatedProducts;
    
    if (selectedSet.has(productId)) {
        selectedSet.delete(productId);
    } else {
        selectedSet.add(productId);
    }
    
    loadAssociationProducts();
}

function toggleSelectAllUnassociated() {
    const checkAll = document.getElementById('select-all-unassociated').checked;
    
    if (checkAll) {
        const items = document.querySelectorAll('#unassociated-products-list .association-product-item');
        items.forEach(item => {
            const checkbox = item.querySelector('input[type="checkbox"]');
            if (checkbox && !checkbox.checked) {
                const onclickAttr = checkbox.getAttribute('onchange');
                const match = onclickAttr.match(/toggleProductSelection\((\d+),/);
                if (match) {
                    selectedUnassociatedProducts.add(parseInt(match[1]));
                }
            }
        });
    } else {
        selectedUnassociatedProducts.clear();
    }
    
    loadAssociationProducts();
}

function toggleSelectAllAssociated() {
    const checkAll = document.getElementById('select-all-associated').checked;
    
    if (checkAll) {
        const items = document.querySelectorAll('#associated-products-list .association-product-item');
        items.forEach(item => {
            const checkbox = item.querySelector('input[type="checkbox"]');
            if (checkbox && !checkbox.checked) {
                const onclickAttr = checkbox.getAttribute('onchange');
                const match = onclickAttr.match(/toggleProductSelection\((\d+),/);
                if (match) {
                    selectedAssociatedProducts.add(parseInt(match[1]));
                }
            }
        });
    } else {
        selectedAssociatedProducts.clear();
    }
    
    loadAssociationProducts();
}

async function batchAssociateToCategory() {
    if (!selectedAssociationCategory) {
        showToast('请先选择分类');
        return;
    }
    
    if (selectedUnassociatedProducts.size === 0) {
        showToast('请先选择要关联的商品');
        return;
    }
    
    try {
        const response = await fetch(`/api/categories/${selectedAssociationCategory}/products/batch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                product_ids: Array.from(selectedUnassociatedProducts)
            })
        });
        
        if (response.ok) {
            selectedUnassociatedProducts.clear();
            await loadAssociationProducts();
            await loadCategoriesForAdmin();
            await loadCategoriesForShop();
            showToast('批量关联成功！');
        } else {
            const data = await response.json();
            showToast(data.error || '关联失败');
        }
    } catch (error) {
        showToast('关联失败，请重试');
    }
}

async function batchRemoveAssociation() {
    if (!selectedAssociationCategory) {
        showToast('请先选择分类');
        return;
    }
    
    if (selectedAssociatedProducts.size === 0) {
        showToast('请先选择要移除的商品');
        return;
    }
    
    try {
        const response = await fetch(`/api/categories/${selectedAssociationCategory}/products/batch`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                product_ids: Array.from(selectedAssociatedProducts)
            })
        });
        
        if (response.ok) {
            selectedAssociatedProducts.clear();
            await loadAssociationProducts();
            await loadCategoriesForAdmin();
            await loadCategoriesForShop();
            showToast('批量移除成功！');
        } else {
            const data = await response.json();
            showToast(data.error || '移除失败');
        }
    } catch (error) {
        showToast('移除失败，请重试');
    }
}

async function associateSingleProduct(productId) {
    if (!selectedAssociationCategory) {
        showToast('请先选择分类');
        return;
    }
    
    try {
        const response = await fetch(`/api/products/${productId}/categories`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                category_ids: [selectedAssociationCategory]
            })
        });
        
        if (response.ok) {
            await loadAssociationProducts();
            await loadCategoriesForAdmin();
            await loadCategoriesForShop();
            showToast('关联成功！');
        } else {
            const data = await response.json();
            showToast(data.error || '关联失败');
        }
    } catch (error) {
        showToast('关联失败，请重试');
    }
}

async function removeSingleAssociation(productId) {
    if (!selectedAssociationCategory) {
        showToast('请先选择分类');
        return;
    }
    
    try {
        const response = await fetch(`/api/products/${productId}/categories/${selectedAssociationCategory}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            await loadAssociationProducts();
            await loadCategoriesForAdmin();
            await loadCategoriesForShop();
            showToast('已移除关联！');
        } else {
            const data = await response.json();
            showToast(data.error || '移除失败');
        }
    } catch (error) {
        showToast('移除失败，请重试');
    }
}

let draggedItem = null;
let currentDragState = null;

function setupDragAndDrop() {
    const treeContainer = document.getElementById('admin-category-tree');
    if (!treeContainer) return;

    const items = treeContainer.querySelectorAll('.tree-item');

    items.forEach(item => {
        item.removeEventListener('dragstart', handleDragStart);
        item.removeEventListener('dragend', handleDragEnd);
        item.removeEventListener('dragover', handleDragOver);
        item.removeEventListener('dragleave', handleDragLeave);
        item.removeEventListener('drop', handleDrop);
        
        item.addEventListener('dragstart', handleDragStart);
        item.addEventListener('dragend', handleDragEnd);
        item.addEventListener('dragover', handleDragOver);
        item.addEventListener('dragleave', handleDragLeave);
        item.addEventListener('drop', handleDrop);
    });
}

function handleDragStart(e) {
    draggedItem = e.currentTarget;
    draggedItem.classList.add('dragging');
    
    const draggedId = parseInt(draggedItem.dataset.categoryId);
    const draggedParentId = parseInt(draggedItem.dataset.parentId);
    
    currentDragState = {
        draggedId: draggedId,
        draggedParentId: draggedParentId,
        targetId: null,
        targetParentId: null,
        position: null
    };
    
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', draggedId.toString());
    
    setTimeout(() => {
        if (draggedItem) {
            draggedItem.style.opacity = '0.5';
        }
    }, 0);
}

function handleDragEnd(e) {
    if (draggedItem) {
        draggedItem.classList.remove('dragging');
        draggedItem.style.opacity = '';
        draggedItem = null;
    }
    
    currentDragState = null;
    
    document.querySelectorAll('.drop-before, .drop-after, .drop-inside, .drop-inside-disabled').forEach(el => {
        el.classList.remove('drop-before', 'drop-after', 'drop-inside', 'drop-inside-disabled');
    });
}

function getCategoryLevel(categoryId) {
    let level = 0;
    let currentId = categoryId;
    
    while (true) {
        const category = categoriesData.flat.find(c => c.id === currentId);
        if (!category || category.parent_id === 0) break;
        level++;
        currentId = category.parent_id;
    }
    
    return level;
}

function handleDragOver(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    
    if (!draggedItem || !currentDragState) return;
    
    const targetItem = e.currentTarget;
    
    if (targetItem === draggedItem) return;
    
    const draggedId = currentDragState.draggedId;
    const draggedParentId = currentDragState.draggedParentId;
    
    const targetId = parseInt(targetItem.dataset.categoryId);
    const targetParentId = parseInt(targetItem.dataset.parentId);
    
    if (isDescendant(draggedId, targetId)) {
        return;
    }

    const rect = targetItem.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const height = rect.height;
    
    const draggedLevel = getCategoryLevel(draggedId);
    const targetLevel = getCategoryLevel(targetId);
    const isSameLevel = (draggedParentId === targetParentId);
    
    document.querySelectorAll('.drop-before, .drop-after, .drop-inside, .drop-inside-disabled').forEach(el => {
        el.classList.remove('drop-before', 'drop-after', 'drop-inside', 'drop-inside-disabled');
    });
    
    let position;
    
    if (y < height * 0.33) {
        position = 'before';
        targetItem.classList.add('drop-before');
    } else if (y > height * 0.67) {
        position = 'after';
        targetItem.classList.add('drop-after');
    } else {
        if (isSameLevel) {
            position = 'inside-disabled';
            targetItem.classList.add('drop-inside-disabled');
        } else {
            position = 'inside';
            targetItem.classList.add('drop-inside');
        }
    }
    
    currentDragState.targetId = targetId;
    currentDragState.targetParentId = targetParentId;
    currentDragState.position = position;
}

function handleDragLeave(e) {
    e.currentTarget.classList.remove('drop-before', 'drop-after', 'drop-inside', 'drop-inside-disabled');
}

async function handleDrop(e) {
    e.preventDefault();
    
    if (!draggedItem || !currentDragState) return;
    
    const { draggedId, targetId, targetParentId, position } = currentDragState;
    
    if (isDescendant(draggedId, targetId)) {
        showToast('不能将父分类拖入子分类中');
        handleDragEnd(e);
        return;
    }
    
    if (position === 'inside-disabled') {
        showToast('同级分类请拖到上方或下方交换顺序');
        handleDragEnd(e);
        return;
    }
    
    let newParentId;
    let actualPosition;
    
    if (position === 'before' || position === 'after') {
        newParentId = targetParentId;
        actualPosition = position;
    } else if (position === 'inside') {
        newParentId = targetId;
        actualPosition = 'inside';
    } else {
        handleDragEnd(e);
        return;
    }

    const success = await updateCategoryPosition(draggedId, newParentId, targetId, actualPosition);
    
    handleDragEnd(e);
}

function isDescendant(ancestorId, descendantId) {
    if (ancestorId === descendantId) return false;
    
    const checkDescendant = (parentId) => {
        const children = categoriesData.flat.filter(c => c.parent_id === parentId);
        for (const child of children) {
            if (child.id === descendantId) return true;
            if (checkDescendant(child.id)) return true;
        }
        return false;
    };
    
    return checkDescendant(ancestorId);
}

async function updateCategoryPosition(draggedId, newParentId, targetId, position) {
    const draggedCategory = categoriesData.flat.find(c => c.id === draggedId);
    if (!draggedCategory) return false;

    const oldParentId = draggedCategory.parent_id;
    
    let orders = [];
    
    if (oldParentId !== newParentId) {
        const oldSiblings = categoriesData.flat.filter(c => c.parent_id === oldParentId && c.id !== draggedId);
        oldSiblings.sort((a, b) => a.sort_order - b.sort_order);
        oldSiblings.forEach((sibling, index) => {
            sibling.sort_order = index;
            orders.push({ id: sibling.id, sort_order: index });
        });
    }
    
    const newSiblings = categoriesData.flat.filter(c => c.parent_id === newParentId && c.id !== draggedId);
    newSiblings.sort((a, b) => a.sort_order - b.sort_order);
    
    let insertIndex;
    
    if (position === 'inside') {
        insertIndex = 0;
    } else {
        insertIndex = newSiblings.findIndex(c => c.id === targetId);
        if (insertIndex === -1) {
            insertIndex = newSiblings.length;
        } else if (position === 'after') {
            insertIndex += 1;
        }
    }
    
    newSiblings.splice(insertIndex, 0, { ...draggedCategory, parent_id: newParentId });
    
    newSiblings.forEach((item, index) => {
        item.sort_order = index;
        if (item.id === draggedId) {
            orders.push({ 
                id: item.id, 
                parent_id: newParentId, 
                sort_order: index 
            });
        } else {
            const existingOrder = orders.find(o => o.id === item.id);
            if (existingOrder) {
                existingOrder.sort_order = index;
            } else {
                orders.push({ id: item.id, sort_order: index });
            }
        }
    });

    try {
        const response = await fetch('/api/categories/batch/reorder', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orders })
        });
        
        if (response.ok) {
            await loadCategoriesForAdmin();
            await loadCategoriesForShop();
            
            let message = '排序更新成功！';
            if (position === 'inside') {
                const targetCategory = categoriesData.flat.find(c => c.id === newParentId);
                if (targetCategory) {
                    message = `已将分类设为「${targetCategory.name}」的子分类`;
                }
            }
            showToast(message);
            return true;
        } else {
            const data = await response.json();
            showToast(data.error || '排序更新失败');
            return false;
        }
    } catch (error) {
        showToast('排序更新失败，请重试');
        return false;
    }
}
