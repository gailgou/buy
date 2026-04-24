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
    const taskForm = document.getElementById('add-task-form');
    if (taskForm) {
        taskForm.addEventListener('submit', handleAddTask);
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
            await recordBrowseActivity(productId, 3);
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
        loadProducts();
    } else if (page === 'orders') {
        loadOrders();
    } else if (page === 'admin') {
        loadAdminProducts();
        loadAdminTasks();
    } else if (page === 'cart') {
        loadCart();
    } else if (page === 'tasks') {
        loadUserTasks();
        loadRewardsSummary();
    } else if (page === 'rewards') {
        loadRewards();
    }
}

let currentTaskTab = 'daily';
let currentAdminTab = 'products';
let rewardsPage = 1;
const rewardsPageSize = 20;

function switchAdminTab(tab) {
    currentAdminTab = tab;
    document.querySelectorAll('#admin-page .tab-btn').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    document.getElementById('admin-products-section').style.display = tab === 'products' ? 'block' : 'none';
    document.getElementById('admin-tasks-section').style.display = tab === 'tasks' ? 'block' : 'none';
    
    if (tab === 'products') {
        loadAdminProducts();
    } else if (tab === 'tasks') {
        loadAdminTasks();
    }
}

function switchTaskTab(tab) {
    currentTaskTab = tab;
    document.querySelectorAll('#tasks-page .tab-btn').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
    
    document.getElementById('tasks-daily').style.display = tab === 'daily' ? 'block' : 'none';
    document.getElementById('tasks-period').style.display = tab === 'period' ? 'block' : 'none';
    document.getElementById('tasks-exclusive').style.display = tab === 'exclusive' ? 'block' : 'none';
}

function toggleTaskCategoryFields() {
    const category = document.getElementById('task-category').value;
    
    document.getElementById('daily-fields').style.display = category === 'daily' ? 'block' : 'none';
    document.getElementById('period-fields').style.display = category === 'period' ? 'block' : 'none';
    document.getElementById('exclusive-fields').style.display = category === 'exclusive' ? 'block' : 'none';
}

function updateTargetLabel() {
    const taskType = document.getElementById('task-type').value;
    const label = document.getElementById('task-target-label');
    const hint = document.getElementById('task-target-hint');
    
    if (taskType === 'browse_duration') {
        label.textContent = '目标时长（秒）*';
        hint.textContent = '例如：设置60表示需要累计浏览60秒';
        hint.style.display = 'block';
    } else if (taskType === 'signin') {
        label.textContent = '目标数量 *';
        hint.textContent = '签到任务通常设为1';
        hint.style.display = 'block';
    } else if (taskType === 'browse_products') {
        label.textContent = '目标数量（个）*';
        hint.textContent = '需要浏览的商品数量';
        hint.style.display = 'block';
    } else if (taskType === 'order_products') {
        label.textContent = '目标数量（件）*';
        hint.textContent = '需要下单购买的商品件数';
        hint.style.display = 'block';
    } else {
        label.textContent = '目标数量 *';
        hint.style.display = 'none';
    }
}

async function loadAdminTasks() {
    try {
        const response = await fetch('/api/admin/tasks');
        if (response.ok) {
            const tasks = await response.json();
            renderAdminTasks(tasks);
        }
    } catch (error) {
        console.error('Load admin tasks error:', error);
    }
}

function renderAdminTasks(tasks) {
    const container = document.getElementById('admin-tasks-container');
    
    if (!tasks || tasks.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📋</div>
                <p>暂无任务</p>
            </div>
        `;
        return;
    }
    
    const categoryNames = {
        daily: '日常任务',
        period: '周期任务',
        exclusive: '专属任务'
    };
    
    const typeNames = {
        signin: '签到任务',
        browse_products: '浏览商品数量',
        order_products: '下单商品数量',
        browse_duration: '浏览时长'
    };
    
    container.innerHTML = tasks.map(task => `
        <div class="admin-task-card">
            <div class="task-info">
                <h4>${task.name}</h4>
                <p class="task-desc">${task.description || '暂无描述'}</p>
                <div class="task-meta">
                    <span class="meta-item">分类: ${categoryNames[task.task_category] || task.task_category}</span>
                    <span class="meta-item">类型: ${typeNames[task.task_type] || task.task_type}</span>
                    <span class="meta-item">奖励: ¥${task.reward_amount}</span>
                    <span class="meta-item">目标: ${task.target_count}</span>
                    <span class="meta-item ${task.is_active ? 'status-active' : 'status-inactive'}">
                        ${task.is_active ? '启用' : '禁用'}
                    </span>
                </div>
                ${task.task_category === 'daily' && task.refresh_interval > 0 ? 
                    `<div class="task-meta"><span class="meta-item">刷新间隔: ${task.refresh_interval}分钟</span></div>` : ''}
                ${task.task_category === 'period' ? 
                    `<div class="task-meta">
                        ${task.valid_from ? `<span class="meta-item">开始: ${new Date(task.valid_from).toLocaleString('zh-CN')}</span>` : ''}
                        ${task.valid_to ? `<span class="meta-item">结束: ${new Date(task.valid_to).toLocaleString('zh-CN')}</span>` : ''}
                    </div>` : ''}
            </div>
            <div class="task-actions">
                <button class="btn btn-secondary" onclick="editTask(${task.id})">编辑</button>
                <button class="btn btn-danger" onclick="deleteTask(${task.id})">删除</button>
            </div>
        </div>
    `).join('');
}

async function loadUserTasks() {
    try {
        const response = await fetch('/api/tasks');
        if (response.ok) {
            const tasksByCategory = await response.json();
            renderUserTasks(tasksByCategory);
        }
    } catch (error) {
        console.error('Load user tasks error:', error);
    }
}

function renderUserTasks(tasksByCategory) {
    const typeIcons = {
        signin: '📅',
        browse_products: '👁️',
        order_products: '🛒',
        browse_duration: '⏱️'
    };
    
    const typeNames = {
        signin: '签到任务',
        browse_products: '浏览商品',
        order_products: '下单商品',
        browse_duration: '浏览时长'
    };
    
    const statusLabels = {
        available: { text: '立即参与', class: 'status-available' },
        in_progress: { text: '进行中', class: 'status-progress' },
        completed: { text: '已完成', class: 'status-completed' },
        claimed: { text: '已领取', class: 'status-claimed' },
        cooling: { text: '冷却中', class: 'status-cooling' },
        not_started: { text: '未开始', class: 'status-pending' },
        expired: { text: '已过期', class: 'status-expired' }
    };
    
    function formatDuration(seconds) {
        if (seconds < 60) {
            return `${seconds} 秒`;
        } else if (seconds < 3600) {
            const minutes = Math.floor(seconds / 60);
            const remainingSeconds = seconds % 60;
            if (remainingSeconds === 0) {
                return `${minutes} 分钟`;
            }
            return `${minutes}分${remainingSeconds}秒`;
        } else {
            const hours = Math.floor(seconds / 3600);
            const minutes = Math.floor((seconds % 3600) / 60);
            if (minutes === 0) {
                return `${hours} 小时`;
            }
            return `${hours}时${minutes}分`;
        }
    }
    
    function getTargetLabel(task) {
        if (task.task_type === 'signin') {
            return '签到';
        } else if (task.task_type === 'browse_products') {
            return `${task.target_count} 个商品`;
        } else if (task.task_type === 'order_products') {
            return `${task.target_count} 件商品`;
        } else if (task.task_type === 'browse_duration') {
            return formatDuration(task.target_count);
        }
        return task.target_count;
    }
    
    function renderTaskList(tasks, containerId) {
        const container = document.getElementById(containerId);
        
        if (!tasks || tasks.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <div class="icon">📋</div>
                    <p>暂无任务</p>
                </div>
            `;
            return;
        }
        
        container.innerHTML = tasks.map(task => {
            const progress = task.progress || 0;
            const target = task.target_count || 1;
            const progressPercent = Math.min(100, (progress / target) * 100);
            const status = statusLabels[task.display_status] || statusLabels.available;
            
            let actionBtn = '';
            if (task.can_claim) {
                actionBtn = `<button class="btn btn-primary" onclick="claimTaskReward(${task.id})">领取奖励</button>`;
            } else if (task.display_status === 'available' && task.task_type === 'signin') {
                actionBtn = `<button class="btn btn-primary" onclick="userSignIn()">立即签到</button>`;
            } else if (task.display_status === 'available' && (task.task_type === 'browse_products' || task.task_type === 'browse_duration')) {
                actionBtn = `<button class="btn btn-secondary" onclick="showPage('shop')">去浏览商品</button>`;
            } else if (task.display_status === 'available' && task.task_type === 'order_products') {
                actionBtn = `<button class="btn btn-secondary" onclick="showPage('shop')">去下单</button>`;
            } else if (task.display_status === 'in_progress' && (task.task_type === 'browse_products' || task.task_type === 'browse_duration')) {
                actionBtn = `<button class="btn btn-secondary" onclick="showPage('shop')">继续浏览</button>`;
            } else if (task.display_status === 'in_progress' && task.task_type === 'order_products') {
                actionBtn = `<button class="btn btn-secondary" onclick="showPage('shop')">继续下单</button>`;
            } else if (task.display_status === 'cooling' && task.next_available_time) {
                const nextTime = new Date(task.next_available_time);
                actionBtn = `<span class="cooling-text">下次可参与: ${nextTime.toLocaleTimeString('zh-CN')}</span>`;
            }
            
            let progressLabel = '';
            if (task.task_type === 'browse_duration') {
                progressLabel = `${formatDuration(progress)} / ${formatDuration(target)}`;
            } else {
                progressLabel = `${progress} / ${target}`;
            }
            
            return `
                <div class="task-card">
                    <div class="task-header">
                        <span class="task-icon">${typeIcons[task.task_type] || '📋'}</span>
                        <div class="task-title">
                            <h4>${task.name}</h4>
                            <span class="task-type-tag">${typeNames[task.task_type] || task.task_type}</span>
                        </div>
                        <span class="task-reward">+¥${task.reward_amount.toFixed(2)}</span>
                    </div>
                    <p class="task-description">${task.description || '完成任务获得奖励'}</p>
                    <div class="task-progress">
                        <div class="progress-bar">
                            <div class="progress-fill" style="width: ${progressPercent}%"></div>
                        </div>
                        <span class="progress-text">${progressLabel}</span>
                    </div>
                    <div class="task-footer">
                        <span class="task-status ${status.class}">${status.text}</span>
                        ${actionBtn}
                    </div>
                </div>
            `;
        }).join('');
    }
    
    renderTaskList(tasksByCategory.daily, 'daily-tasks-container');
    renderTaskList(tasksByCategory.period, 'period-tasks-container');
    renderTaskList(tasksByCategory.exclusive, 'exclusive-tasks-container');
}

async function loadRewardsSummary() {
    try {
        const response = await fetch('/api/tasks/rewards?page=1&pageSize=1');
        if (response.ok) {
            const data = await response.json();
            document.getElementById('total-earned').textContent = `¥${data.total_earned.toFixed(2)}`;
        }
    } catch (error) {
        console.error('Load rewards summary error:', error);
    }
}

async function loadRewards(page = 1) {
    rewardsPage = page;
    try {
        const response = await fetch(`/api/tasks/rewards?page=${page}&pageSize=${rewardsPageSize}`);
        if (response.ok) {
            const data = await response.json();
            document.getElementById('rewards-total-earned').textContent = `¥${data.total_earned.toFixed(2)}`;
            renderRewards(data.rewards, data.pagination);
        }
    } catch (error) {
        console.error('Load rewards error:', error);
    }
}

function renderRewards(rewards, pagination) {
    const container = document.getElementById('rewards-container');
    const paginationContainer = document.getElementById('rewards-pagination');
    
    if (!rewards || rewards.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">💰</div>
                <p>暂无收益记录</p>
            </div>
        `;
        paginationContainer.style.display = 'none';
        return;
    }
    
    container.innerHTML = rewards.map(reward => `
        <div class="reward-card">
            <div class="reward-info">
                <span class="reward-icon">🎁</span>
                <div class="reward-details">
                    <h4>${reward.task_name}</h4>
                    <p class="reward-time">${new Date(reward.created_at).toLocaleString('zh-CN')}</p>
                </div>
            </div>
            <span class="reward-amount">+¥${reward.reward_amount.toFixed(2)}</span>
        </div>
    `).join('');
    
    if (pagination.totalPages > 1) {
        paginationContainer.style.display = 'flex';
        let paginationHtml = '';
        
        if (pagination.page > 1) {
            paginationHtml += `<button class="page-btn" onclick="loadRewards(${pagination.page - 1})">上一页</button>`;
        }
        
        paginationHtml += `<span class="page-info">第 ${pagination.page} 页 / 共 ${pagination.totalPages} 页</span>`;
        
        if (pagination.page < pagination.totalPages) {
            paginationHtml += `<button class="page-btn" onclick="loadRewards(${pagination.page + 1})">下一页</button>`;
        }
        
        paginationContainer.innerHTML = paginationHtml;
    } else {
        paginationContainer.style.display = 'none';
    }
}

async function userSignIn() {
    try {
        const response = await fetch('/api/tasks/signin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        const data = await response.json();
        
        if (response.ok) {
            showToast('签到成功！');
            loadUserTasks();
        } else {
            showToast(data.error || '签到失败');
        }
    } catch (error) {
        showToast('签到失败，请重试');
    }
}

async function claimTaskReward(taskId) {
    try {
        const response = await fetch(`/api/tasks/claim/${taskId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        const data = await response.json();
        
        if (response.ok) {
            showToast(data.message);
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            loadUserTasks();
            loadRewardsSummary();
        } else {
            showToast(data.error || '领取失败');
        }
    } catch (error) {
        showToast('领取失败，请重试');
    }
}

async function handleAddTask(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-task-id').value;
    const category = document.getElementById('task-category').value;
    
    const taskData = {
        name: document.getElementById('task-name').value,
        description: document.getElementById('task-description').value,
        task_category: category,
        task_type: document.getElementById('task-type').value,
        reward_amount: parseFloat(document.getElementById('task-reward').value) || 0,
        target_count: parseInt(document.getElementById('task-target-count').value) || 1,
        refresh_interval: parseInt(document.getElementById('task-refresh-interval').value) || 0,
        valid_from: document.getElementById('task-valid-from').value || null,
        valid_to: document.getElementById('task-valid-to').value || null,
        target_user_ids: document.getElementById('task-target-users').value || null,
        sort_order: parseInt(document.getElementById('task-sort-order').value) || 0,
        is_active: parseInt(document.getElementById('task-is-active').value)
    };
    
    if (!taskData.name || !taskData.task_category || !taskData.task_type) {
        showError('task-error', '请填写必填项');
        return;
    }
    
    if (taskData.reward_amount < 0) {
        showError('task-error', '奖励金额不能为负数');
        return;
    }
    
    try {
        const url = editId ? `/api/admin/tasks/${editId}` : '/api/admin/tasks';
        const method = editId ? 'PUT' : 'POST';
        
        const response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(taskData)
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('add-task');
            clearTaskForm();
            loadAdminTasks();
            showToast(editId ? '任务更新成功！' : '任务创建成功！');
        } else {
            showError('task-error', data.error || '操作失败');
        }
    } catch (error) {
        showError('task-error', '操作失败，请重试');
    }
}

function clearTaskForm() {
    document.getElementById('edit-task-id').value = '';
    document.getElementById('task-name').value = '';
    document.getElementById('task-description').value = '';
    document.getElementById('task-category').value = 'daily';
    document.getElementById('task-type').value = 'signin';
    document.getElementById('task-reward').value = '';
    document.getElementById('task-target-count').value = '1';
    document.getElementById('task-refresh-interval').value = '0';
    document.getElementById('task-valid-from').value = '';
    document.getElementById('task-valid-to').value = '';
    document.getElementById('task-target-users').value = '';
    document.getElementById('task-sort-order').value = '0';
    document.getElementById('task-is-active').value = '1';
    document.getElementById('add-task-title').textContent = '新建任务';
    toggleTaskCategoryFields();
}

function editTask(taskId) {
    fetch(`/api/admin/tasks/${taskId}`)
        .then(response => response.json())
        .then(task => {
            document.getElementById('edit-task-id').value = task.id;
            document.getElementById('task-name').value = task.name;
            document.getElementById('task-description').value = task.description || '';
            document.getElementById('task-category').value = task.task_category;
            document.getElementById('task-type').value = task.task_type;
            document.getElementById('task-reward').value = task.reward_amount;
            document.getElementById('task-target-count').value = task.target_count;
            document.getElementById('task-refresh-interval').value = task.refresh_interval || 0;
            document.getElementById('task-valid-from').value = task.valid_from ? task.valid_from.slice(0, 16) : '';
            document.getElementById('task-valid-to').value = task.valid_to ? task.valid_to.slice(0, 16) : '';
            document.getElementById('task-target-users').value = task.target_user_ids || '';
            document.getElementById('task-sort-order').value = task.sort_order || 0;
            document.getElementById('task-is-active').value = task.is_active ? '1' : '0';
            document.getElementById('add-task-title').textContent = '编辑任务';
            toggleTaskCategoryFields();
            showModal('add-task');
        })
        .catch(() => showToast('加载任务信息失败'));
}

async function deleteTask(taskId) {
    if (!confirm('确定要删除这个任务吗？')) return;
    
    try {
        const response = await fetch(`/api/admin/tasks/${taskId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadAdminTasks();
            showToast('任务已删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function recordBrowseActivity(productId, duration = 0) {
    if (!currentUser) return;
    
    try {
        await fetch('/api/tasks/browse', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                product_id: productId,
                duration: duration
            })
        });
    } catch (error) {
        console.error('Record browse error:', error);
    }
}
