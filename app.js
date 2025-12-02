// ===== Глобальные переменные =====
let currentStoryId = null;
let currentPlayerId = null;
let stories = {};
let apiSettings = {
    apiKey: '',
    model: 'openai/gpt-4'
};

// Мультиплеер через localStorage (для демо - можно заменить на WebSocket)
let syncInterval = null;
let lastLogHash = '';
let lastPlayersHash = '';

// Онлайн сервер для мультиплеера
let serverUrl = '';
let isOnlineMode = false;

// ===== Инициализация =====
document.addEventListener('DOMContentLoaded', () => {
    loadFromStorage();
    updateStoriesList();
    
    // Загружаем сохраненные настройки API
    if (apiSettings.apiKey) {
        document.getElementById('api-key').value = apiSettings.apiKey;
    }
    if (apiSettings.model) {
        document.getElementById('model-name').value = apiSettings.model;
    }
    
    // Загружаем JSONBin ключ
    const savedJsonbinKey = localStorage.getItem('openworld-rpg-jsonbin-key');
    if (savedJsonbinKey) {
        jsonbinKey = savedJsonbinKey;
        document.getElementById('jsonbin-key').value = savedJsonbinKey;
    }
});

// ===== Навигация =====
function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const screen = document.getElementById(screenId);
    if (screen) {
        screen.classList.add('active');
    }
    
    if (screenId === 'stories-list') {
        updateStoriesList();
    }
    
    // Остановить синхронизацию если выходим из игры
    if (screenId !== 'game-screen' && syncInterval) {
        clearInterval(syncInterval);
        syncInterval = null;
    }
}

// ===== Настройки API =====
function saveAPISettings() {
    apiSettings.apiKey = document.getElementById('api-key').value.trim();
    apiSettings.model = document.getElementById('model-name').value.trim() || 'openai/gpt-4';
    
    const jsonbinInput = document.getElementById('jsonbin-key');
    if (jsonbinInput && jsonbinInput.value.trim()) {
        jsonbinKey = jsonbinInput.value.trim();
        localStorage.setItem('openworld-rpg-jsonbin-key', jsonbinKey);
    }
    
    saveToStorage();
    showNotification('Настройки сохранены!', 'success');
}

// ===== UI Helpers для онлайн режима =====
function toggleOnlineSettings() {
    const mode = document.getElementById('game-mode').value;
    const onlineSettings = document.getElementById('online-room-settings');
    onlineSettings.classList.toggle('hidden', mode !== 'online');
}

function showJoinTab(tab) {
    document.querySelectorAll('.join-tabs .tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.getElementById('join-local').classList.toggle('hidden', tab !== 'local');
    document.getElementById('join-online').classList.toggle('hidden', tab !== 'online');
}

function copyRoomCode() {
    const code = document.getElementById('room-code-text').textContent;
    navigator.clipboard.writeText(code).then(() => {
        showNotification('Код скопирован!', 'success');
    });
}

// ===== Работа с историями =====
async function createStory() {
    const title = document.getElementById('story-title').value.trim();
    const setting = document.getElementById('story-setting').value.trim();
    const intro = document.getElementById('story-intro').value.trim();
    const chapterLength = parseInt(document.getElementById('chapter-length').value) || 10;
    const playerCount = parseInt(document.getElementById('player-count').value) || 2;
    const roomId = document.getElementById('room-id').value.trim() || generateId();
    const gameMode = document.getElementById('game-mode').value;
    
    if (!title) {
        showNotification('Введите название истории!', 'error');
        return;
    }
    
    if (!apiSettings.apiKey) {
        showNotification('Сначала введите API ключ!', 'error');
        return;
    }
    
    if (gameMode === 'online' && !jsonbinKey) {
        showNotification('Для онлайн игры нужен JSONBin API ключ!', 'error');
        return;
    }
    
    const storyId = generateId();
    const playerId = generateId();
    
    const story = {
        id: storyId,
        roomId: roomId,
        title: title,
        setting: setting,
        intro: intro,
        chapterLength: chapterLength,
        playerCount: playerCount,
        currentChapter: 1,
        currentTurn: 0,
        createdAt: new Date().toISOString(),
        players: {},
        log: [],
        pendingActions: {},
        encyclopedia: {
            characters: [],
            locations: [],
            quests: [],
            enemies: [],
            items: [],
            lore: [],
            events: []
        },
        status: 'character-creation',
        isOnline: gameMode === 'online',
        onlineBinId: null
    };
    
    // Добавляем создателя как первого игрока
    story.players[playerId] = {
        id: playerId,
        name: 'Игрок 1',
        character: null,
        isHost: true,
        ready: false,
        lastAction: null,
        lastSeen: Date.now()
    };
    
    stories[storyId] = story;
    currentStoryId = storyId;
    currentPlayerId = playerId;
    
    // Если онлайн режим - создаём комнату на сервере
    if (gameMode === 'online') {
        isOnlineMode = true;
        showNotification('Создание онлайн комнаты...', 'info');
        const binId = await createOnlineRoom(story);
        if (binId) {
            story.onlineBinId = binId;
            showRoomCodeModal(binId);
        }
    }
    
    saveToStorage();
    if (!isOnlineMode) {
        saveSharedStory(story);
    }
    
    showScreen('character-creation');
    showNotification(`История создана! ID: ${roomId}`, 'success');
}

function showRoomCodeModal(code) {
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'room-code-modal';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 500px;">
            <h2>🌐 Онлайн комната создана!</h2>
            <p>Отправьте этот код друзьям для подключения:</p>
            <div class="room-code-display">
                <code id="room-code-text">${code}</code>
                <br>
                <button onclick="copyRoomCode()" class="btn btn-secondary">📋 Копировать код</button>
            </div>
            <p class="hint">Друзья должны выбрать "Присоединиться к игре" → "Онлайн" и вставить этот код</p>
            <button onclick="document.getElementById('room-code-modal').remove()" class="btn btn-primary">Понятно!</button>
        </div>
    `;
    document.body.appendChild(modal);
}

function loadStory(storyId) {
    const story = stories[storyId];
    if (!story) {
        showNotification('История не найдена!', 'error');
        return;
    }
    
    currentStoryId = storyId;
    
    // Проверяем, есть ли мы среди игроков
    const existingPlayer = Object.values(story.players).find(p => p.id === currentPlayerId);
    if (!existingPlayer) {
        // Добавляем нового игрока
        currentPlayerId = generateId();
        story.players[currentPlayerId] = {
            id: currentPlayerId,
            name: `Игрок ${Object.keys(story.players).length + 1}`,
            character: null,
            isHost: false,
            ready: false,
            lastAction: null,
            lastSeen: Date.now()
        };
        saveToStorage();
    }
    
    if (story.status === 'character-creation' && !story.players[currentPlayerId]?.character) {
        showScreen('character-creation');
    } else {
        startGameScreen();
    }
}

function deleteStory(storyId) {
    if (confirm('Вы уверены, что хотите удалить эту историю?')) {
        delete stories[storyId];
        saveToStorage();
        updateStoriesList();
        showNotification('История удалена', 'info');
    }
}

function updateStoriesList() {
    const container = document.getElementById('stories-container');
    const storyList = Object.values(stories);
    
    if (storyList.length === 0) {
        container.innerHTML = '<p style="color: var(--text-secondary); text-align: center;">У вас пока нет историй. Создайте новую!</p>';
        return;
    }
    
    container.innerHTML = storyList.map(story => `
        <div class="story-card">
            <h4>${escapeHtml(story.title)}</h4>
            <p>${escapeHtml(story.setting || 'Без описания')}</p>
            <div class="story-meta">
                <span>Глава ${story.currentChapter}</span>
                <span>Ход ${story.currentTurn}/${story.chapterLength}</span>
            </div>
            <p style="margin-top: 10px; font-size: 0.8rem;">ID: ${story.roomId}</p>
            <div class="story-card-buttons">
                <button onclick="loadStory('${story.id}')" class="btn btn-primary">▶ Играть</button>
                <button onclick="deleteStory('${story.id}')" class="btn btn-danger">🗑</button>
            </div>
        </div>
    `).join('');
}

// ===== Присоединение к игре =====
async function joinGame() {
    const playerName = document.getElementById('player-name').value.trim();
    
    if (!playerName) {
        showNotification('Введите ваше имя!', 'error');
        return;
    }
    
    // Проверяем какой режим выбран
    const isLocalTab = !document.getElementById('join-local').classList.contains('hidden');
    
    let story = null;
    
    if (isLocalTab) {
        // Локальный режим
        const roomId = document.getElementById('join-room-id').value.trim();
        if (!roomId) {
            showNotification('Введите ID комнаты!', 'error');
            return;
        }
        
        story = Object.values(stories).find(s => s.roomId === roomId);
        if (!story) {
            story = loadSharedStory(roomId);
            if (story) {
                stories[story.id] = story;
            }
        }
        
        if (!story) {
            showNotification('Комната не найдена!', 'error');
            return;
        }
        
        isOnlineMode = false;
    } else {
        // Онлайн режим
        const onlineCode = document.getElementById('join-online-code').value.trim();
        if (!onlineCode) {
            showNotification('Введите код комнаты!', 'error');
            return;
        }
        
        if (!jsonbinKey) {
            showNotification('Введите JSONBin API ключ в настройках!', 'error');
            return;
        }
        
        showNotification('Подключение к комнате...', 'info');
        story = await joinOnlineRoom(onlineCode);
        
        if (!story) {
            return; // Ошибка уже показана в joinOnlineRoom
        }
        
        story.onlineBinId = onlineCode;
        stories[story.id] = story;
        isOnlineMode = true;
    }
    
    currentStoryId = story.id;
    currentPlayerId = generateId();
    
    story.players[currentPlayerId] = {
        id: currentPlayerId,
        name: playerName,
        character: null,
        isHost: false,
        ready: false,
        lastAction: null,
        lastSeen: Date.now()
    };
    
    saveToStorage();
    if (isOnlineMode) {
        // Обновляем на сервере
        await fetch(`${JSONBIN_API}/b/${story.onlineBinId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'X-Master-Key': jsonbinKey
            },
            body: JSON.stringify(story)
        });
    } else {
        saveSharedStory(story);
    }
    
    if (story.status === 'character-creation') {
        showScreen('character-creation');
    } else {
        startGameScreen();
    }
    
    showNotification(`Вы присоединились к "${story.title}"!`, 'success');
}

// ===== Персонажи =====
async function generateCharacter() {
    if (!apiSettings.apiKey) {
        showNotification('Сначала введите API ключ!', 'error');
        return;
    }
    
    const story = stories[currentStoryId];
    if (!story) return;
    
    showNotification('Генерация персонажа...', 'info');
    
    const prompt = `Сгенерируй уникального персонажа для ролевой игры в сеттинге: "${story.setting || 'фэнтези'}".

Ответь СТРОГО в формате JSON без дополнительного текста:
{
    "name": "Имя персонажа",
    "race": "Раса",
    "appearance": "Описание внешности (2-3 предложения)",
    "skills": "Навыки и способности (список через запятую)",
    "backstory": "Краткая предыстория (2-3 предложения)",
    "inventory": "Начальный инвентарь (список через запятую)"
}`;

    try {
        const response = await callAI(prompt);
        const jsonMatch = response.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            const character = JSON.parse(jsonMatch[0]);
            document.getElementById('char-name').value = character.name || '';
            document.getElementById('char-race').value = character.race || '';
            document.getElementById('char-appearance').value = character.appearance || '';
            document.getElementById('char-skills').value = character.skills || '';
            document.getElementById('char-backstory').value = character.backstory || '';
            document.getElementById('char-inventory').value = character.inventory || '';
            showNotification('Персонаж сгенерирован!', 'success');
        } else {
            throw new Error('Неверный формат ответа');
        }
    } catch (error) {
        showNotification('Ошибка генерации: ' + error.message, 'error');
    }
}

function saveCharacter() {
    const character = {
        name: document.getElementById('char-name').value.trim(),
        race: document.getElementById('char-race').value.trim(),
        appearance: document.getElementById('char-appearance').value.trim(),
        skills: document.getElementById('char-skills').value.trim(),
        backstory: document.getElementById('char-backstory').value.trim(),
        inventory: document.getElementById('char-inventory').value.trim()
    };
    
    if (!character.name) {
        showNotification('Введите имя персонажа!', 'error');
        return;
    }
    
    const story = stories[currentStoryId];
    if (!story) return;
    
    story.players[currentPlayerId].character = character;
    story.players[currentPlayerId].ready = true;
    story.players[currentPlayerId].name = character.name;
    
    saveToStorage();
    
    // Сохраняем в онлайн или локально
    if (isOnlineMode && story.onlineBinId) {
        syncWithServer();
    } else {
        saveSharedStory(story);
    }
    
    // Проверяем, все ли игроки готовы
    checkAllPlayersReady();
}

async function checkAllPlayersReady() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    const players = Object.values(story.players);
    const readyPlayers = players.filter(p => p.ready);
    
    // Начинаем игру если достаточно игроков ИЛИ если это соло-игра
    const shouldStart = readyPlayers.length >= story.playerCount || 
                        (readyPlayers.length === players.length && players.length > 0) ||
                        (story.playerCount === 1 && readyPlayers.length === 1);
    
    if (shouldStart) {
        story.status = 'playing';
        
        // Генерируем начало истории если его нет
        if (story.log.length === 0) {
            showNotification('Рассказчик готовит начало истории...', 'info');
            await generateStoryIntro();
        }
        
        startGameScreen();
    } else {
        showNotification(`Ожидание игроков: ${readyPlayers.length}/${story.playerCount}`, 'info');
        startGameScreen();
    }
}

// ===== Игровой экран =====
function startGameScreen() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    // Определяем режим
    isOnlineMode = story.isOnline && story.onlineBinId;
    
    showScreen('game-screen');
    
    document.getElementById('current-story-title').textContent = story.title;
    document.getElementById('current-chapter').textContent = story.currentChapter;
    document.getElementById('current-turn').textContent = story.currentTurn;
    document.getElementById('max-turns').textContent = story.chapterLength;
    
    // Сбрасываем хэши для первоначального рендера
    lastLogHash = '';
    lastPlayersHash = '';
    
    updatePlayersPanel();
    renderGameLog();
    updateInputState();
    
    // Запускаем синхронизацию для мультиплеера
    startSync();
}

function updatePlayersPanel() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    const container = document.getElementById('players-list');
    const players = Object.values(story.players);
    
    container.innerHTML = players.map(player => {
        const isOnline = Date.now() - player.lastSeen < 10000;
        const hasAction = story.pendingActions[player.id];
        let statusClass = isOnline ? (hasAction ? '' : 'waiting') : 'offline';
        
        return `
            <div class="player-item">
                <div class="player-status ${statusClass}"></div>
                <div class="player-info">
                    <div class="player-name">${escapeHtml(player.name)}${player.isHost ? ' 👑' : ''}</div>
                    <div class="player-character">${player.character ? escapeHtml(player.character.race) : 'Создаёт персонажа...'}</div>
                </div>
            </div>
        `;
    }).join('');
}

function renderGameLog() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    const container = document.getElementById('game-log');
    
    if (story.log.length === 0) {
        container.innerHTML = '<div class="log-entry system">История ещё не началась. Ожидание игроков...</div>';
        return;
    }
    
    container.innerHTML = story.log.map(entry => {
        let entryClass = entry.type;
        if (entry.isChapterEnd) entryClass += ' chapter-end';
        
        return `
            <div class="log-entry ${entryClass}">
                <div class="log-header">
                    <span class="log-author">${escapeHtml(entry.author)}</span>
                    <span class="log-time">${formatTime(entry.timestamp)}</span>
                </div>
                <div class="log-content">${escapeHtml(entry.content)}</div>
            </div>
        `;
    }).join('');
    
    container.scrollTop = container.scrollHeight;
}

function updateInputState() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    const actionInput = document.getElementById('player-action');
    const submitBtn = document.getElementById('submit-action-btn');
    const continueBtn = document.getElementById('continue-chapter-btn');
    const waitingIndicator = document.getElementById('waiting-indicator');
    
    const hasSubmitted = story.pendingActions[currentPlayerId];
    const isChapterEnd = story.currentTurn >= story.chapterLength;
    
    if (isChapterEnd) {
        actionInput.disabled = true;
        submitBtn.classList.add('hidden');
        continueBtn.classList.remove('hidden');
        waitingIndicator.classList.add('hidden');
    } else if (hasSubmitted) {
        actionInput.disabled = true;
        submitBtn.disabled = true;
        waitingIndicator.classList.remove('hidden');
        updateWaitingPlayers();
    } else {
        actionInput.disabled = false;
        submitBtn.disabled = false;
        waitingIndicator.classList.add('hidden');
        continueBtn.classList.add('hidden');
    }
}

function updateWaitingPlayers() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    const players = Object.values(story.players).filter(p => p.ready);
    const waitingFor = players.filter(p => !story.pendingActions[p.id]);
    
    document.getElementById('waiting-players').textContent = 
        waitingFor.length > 0 
            ? `Ожидаем: ${waitingFor.map(p => p.name).join(', ')}`
            : 'Все готовы!';
}

// ===== Действия игроков =====
async function submitAction() {
    const actionText = document.getElementById('player-action').value.trim();
    if (!actionText) {
        showNotification('Опишите действие вашего персонажа!', 'error');
        return;
    }
    
    const story = stories[currentStoryId];
    if (!story) return;
    
    const player = story.players[currentPlayerId];
    
    // Сохраняем действие
    story.pendingActions[currentPlayerId] = {
        playerId: currentPlayerId,
        playerName: player.name,
        characterName: player.character?.name || player.name,
        action: actionText,
        timestamp: Date.now()
    };
    
    // Добавляем в лог
    story.log.push({
        type: 'player',
        author: player.character?.name || player.name,
        content: actionText,
        timestamp: Date.now()
    });
    
    document.getElementById('player-action').value = '';
    
    saveToStorage();
    
    // Синхронизация
    if (isOnlineMode && story.onlineBinId) {
        await syncWithServer();
    } else {
        saveSharedStory(story);
    }
    
    // Сбрасываем хэш чтобы обновить UI
    lastLogHash = '';
    renderGameLog();
    updateInputState();
    
    // Проверяем, все ли игроки сделали ход
    await checkAllActionsSubmitted();
}

async function checkAllActionsSubmitted() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    const readyPlayers = Object.values(story.players).filter(p => p.ready);
    const allSubmitted = readyPlayers.every(p => story.pendingActions[p.id]);
    
    if (allSubmitted && readyPlayers.length > 0) {
        await processNarratorResponse();
    }
}

async function processNarratorResponse() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    // Только хост генерирует ответ рассказчика
    const currentPlayer = story.players[currentPlayerId];
    if (!currentPlayer.isHost) {
        return;
    }
    
    showNotification('Рассказчик думает...', 'info');
    
    try {
        const response = await generateNarratorResponse();
        
        story.currentTurn++;
        
        const isChapterEnd = story.currentTurn >= story.chapterLength;
        
        story.log.push({
            type: 'narrator',
            author: '📖 Рассказчик',
            content: response,
            timestamp: Date.now(),
            isChapterEnd: isChapterEnd
        });
        
        if (isChapterEnd) {
            story.log.push({
                type: 'system',
                author: 'Система',
                content: `🎉 Конец главы ${story.currentChapter}! Нажмите "Продолжить приключение" для новой главы.`,
                timestamp: Date.now()
            });
        }
        
        // Очищаем действия
        story.pendingActions = {};
        
        saveToStorage();
        
        // Синхронизация
        if (isOnlineMode && story.onlineBinId) {
            await fetch(`${JSONBIN_API}/b/${story.onlineBinId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Master-Key': jsonbinKey
                },
                body: JSON.stringify(story)
            });
        } else {
            saveSharedStory(story);
        }
        
        // Сбрасываем хэш чтобы обновить UI
        lastLogHash = '';
        renderGameLog();
        updateInputState();
        updatePlayersPanel();
        
        // Обновляем прогресс
        document.getElementById('current-turn').textContent = story.currentTurn;
        
        // Автоматически обновляем энциклопедию
        updateEncyclopediaBackground();
        
    } catch (error) {
        showNotification('Ошибка рассказчика: ' + error.message, 'error');
    }
}

async function generateNarratorResponse() {
    const story = stories[currentStoryId];
    const players = Object.values(story.players).filter(p => p.ready);
    const actions = Object.values(story.pendingActions);
    
    const isNearEnd = story.currentTurn >= story.chapterLength - 2;
    const isEnd = story.currentTurn >= story.chapterLength - 1;
    
    let prompt = `Ты - мастер ролевой игры и рассказчик истории в сеттинге: "${story.setting}".

ПЕРСОНАЖИ:
${players.map(p => `- ${p.character.name} (${p.character.race}): ${p.character.skills}`).join('\n')}

ПРЕДЫДУЩИЕ СОБЫТИЯ:
${story.log.slice(-10).map(e => `[${e.author}]: ${e.content}`).join('\n\n')}

ДЕЙСТВИЯ ИГРОКОВ В ЭТОМ ХОДУ:
${actions.map(a => `${a.characterName}: ${a.action}`).join('\n')}

`;

    if (isEnd) {
        prompt += `\nЭто ФИНАЛ ГЛАВЫ ${story.currentChapter}! Создай драматическую развязку текущих событий. Должно быть:
- Кульминация текущего конфликта
- Неожиданный поворот или открытие
- Чёткое завершение текущей арки
- Намёк на будущие приключения`;
    } else if (isNearEnd) {
        prompt += `\nДо конца главы осталось ${story.chapterLength - story.currentTurn} хода. Начинай подводить события к кульминации!`;
    }

    prompt += `\n\nНапиши красочное продолжение истории (3-5 абзацев), описывая:
- Последствия действий каждого игрока
- Реакцию мира и NPC
- Новые детали окружения
- Развитие сюжета

Пиши атмосферно и захватывающе, как в хорошей книге!`;

    return await callAI(prompt);
}

function continueChapter() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    story.currentChapter++;
    story.currentTurn = 0;
    story.pendingActions = {};
    
    story.log.push({
        type: 'system',
        author: 'Система',
        content: `📜 Начало главы ${story.currentChapter}! Новое приключение ждёт героев...`,
        timestamp: Date.now()
    });
    
    saveToStorage();
    
    // Синхронизация
    if (isOnlineMode && story.onlineBinId) {
        fetch(`${JSONBIN_API}/b/${story.onlineBinId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'X-Master-Key': jsonbinKey
            },
            body: JSON.stringify(story)
        });
    } else {
        saveSharedStory(story);
    }
    
    document.getElementById('current-chapter').textContent = story.currentChapter;
    document.getElementById('current-turn').textContent = 0;
    
    lastLogHash = '';
    renderGameLog();
    updateInputState();
    
    showNotification(`Глава ${story.currentChapter} началась!`, 'success');
}

// ===== Генерация начала истории =====
async function generateStoryIntro() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    const players = Object.values(story.players).filter(p => p.ready);
    
    let intro = story.intro;
    
    if (!intro) {
        const prompt = `Ты - мастер ролевой игры. Создай захватывающее начало истории.

Сеттинг: ${story.setting || 'фэнтези мир'}

Персонажи:
${players.map(p => `- ${p.character.name} (${p.character.race}): ${p.character.backstory || 'без предыстории'}`).join('\n')}

Напиши атмосферное начало истории (3-4 абзаца), где:
1. Опиши место действия и атмосферу
2. Объясни, как судьба свела этих героев вместе
3. Создай интригу или намёк на грядущее приключение
4. Закончи моментом, где герои должны принять решение или действовать

Пиши красочно и захватывающе!`;

        try {
            intro = await callAI(prompt);
        } catch (error) {
            intro = `Наши герои оказались вместе в ${story.setting || 'загадочном месте'}. Солнце медленно садится за горизонт, окрашивая небо в багровые тона. Впереди их ждёт опасное, но увлекательное приключение...`;
        }
    }
    
    story.log.push({
        type: 'narrator',
        author: '📖 Рассказчик',
        content: intro,
        timestamp: Date.now()
    });
    
    story.log.push({
        type: 'system',
        author: 'Система',
        content: '⚔️ Игра началась! Опишите, что делает ваш персонаж.',
        timestamp: Date.now()
    });
    
    saveToStorage();
    
    // Синхронизация
    if (isOnlineMode && story.onlineBinId) {
        await fetch(`${JSONBIN_API}/b/${story.onlineBinId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'X-Master-Key': jsonbinKey
            },
            body: JSON.stringify(story)
        });
    } else {
        saveSharedStory(story);
    }
}

// ===== Энциклопедия =====
function showEncyclopedia() {
    document.getElementById('encyclopedia-modal').classList.remove('hidden');
    showEncyclopediaTab('characters');
}

function showEncyclopediaTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    
    const story = stories[currentStoryId];
    if (!story) return;
    
    const body = document.getElementById('encyclopedia-body');
    const items = story.encyclopedia[tab] || [];
    
    if (items.length === 0) {
        body.innerHTML = `<p style="color: var(--text-secondary); text-align: center; padding: 40px;">
            Пока здесь пусто. Нажмите "Обновить энциклопедию" для автоматического заполнения.
        </p>`;
        return;
    }
    
    body.innerHTML = items.map(item => `
        <div class="encyclopedia-item">
            <h4>${escapeHtml(item.name)}</h4>
            <p>${escapeHtml(item.description)}</p>
        </div>
    `).join('');
}

async function updateEncyclopedia() {
    const story = stories[currentStoryId];
    if (!story || story.log.length < 2) {
        showNotification('Недостаточно истории для создания энциклопедии', 'info');
        return;
    }
    
    showNotification('Обновление энциклопедии...', 'info');
    
    const recentLog = story.log.slice(-20).map(e => `[${e.author}]: ${e.content}`).join('\n\n');
    
    const prompt = `Проанализируй этот фрагмент ролевой игры и извлеки важную информацию.

ИСТОРИЯ:
${recentLog}

Ответь СТРОГО в формате JSON:
{
    "characters": [{"name": "Имя", "description": "Описание персонажа или NPC"}],
    "locations": [{"name": "Название", "description": "Описание места"}],
    "quests": [{"name": "Название", "description": "Описание задания или цели"}],
    "enemies": [{"name": "Имя", "description": "Описание врага или монстра"}],
    "items": [{"name": "Название", "description": "Описание предмета"}],
    "lore": [{"name": "Название", "description": "Информация о мире"}],
    "events": [{"name": "Название", "description": "Важное событие"}]
}

Включи только то, что явно упоминается в истории. Если категория пуста, оставь пустой массив.`;

    try {
        const response = await callAI(prompt);
        const jsonMatch = response.match(/\{[\s\S]*\}/);
        
        if (jsonMatch) {
            const data = JSON.parse(jsonMatch[0]);
            
            // Объединяем с существующими данными
            for (const key of Object.keys(data)) {
                if (Array.isArray(data[key]) && story.encyclopedia[key]) {
                    const existingNames = story.encyclopedia[key].map(i => i.name.toLowerCase());
                    const newItems = data[key].filter(i => !existingNames.includes(i.name.toLowerCase()));
                    story.encyclopedia[key] = [...story.encyclopedia[key], ...newItems];
                }
            }
            
            saveToStorage();
            saveSharedStory(story);
            
            showEncyclopediaTab('characters');
            showNotification('Энциклопедия обновлена!', 'success');
        }
    } catch (error) {
        showNotification('Ошибка обновления: ' + error.message, 'error');
    }
}

async function updateEncyclopediaBackground() {
    // Обновляем в фоне каждые 3 хода
    const story = stories[currentStoryId];
    if (story && story.currentTurn % 3 === 0) {
        try {
            await updateEncyclopedia();
        } catch (e) {
            // Игнорируем ошибки фонового обновления
        }
    }
}

// ===== Карточка персонажа =====
function showCharacterSheet() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    const player = story.players[currentPlayerId];
    if (!player || !player.character) {
        showNotification('Персонаж не создан!', 'error');
        return;
    }
    
    const char = player.character;
    
    document.getElementById('character-sheet-content').innerHTML = `
        <h3>👤 ${escapeHtml(char.name)}</h3>
        <p><strong>Раса:</strong> ${escapeHtml(char.race)}</p>
        
        <h3>✨ Внешность</h3>
        <p>${escapeHtml(char.appearance)}</p>
        
        <h3>⚔️ Навыки</h3>
        <p>${escapeHtml(char.skills)}</p>
        
        <h3>📜 Предыстория</h3>
        <p>${escapeHtml(char.backstory)}</p>
        
        <h3>🎒 Инвентарь</h3>
        <p>${escapeHtml(char.inventory)}</p>
    `;
    
    document.getElementById('character-modal').classList.remove('hidden');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.add('hidden');
}

// ===== OpenRouter API =====
async function callAI(prompt) {
    if (!apiSettings.apiKey) {
        throw new Error('API ключ не настроен');
    }
    
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiSettings.apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': window.location.href,
            'X-Title': 'OpenWorld RPG'
        },
        body: JSON.stringify({
            model: apiSettings.model,
            messages: [
                {
                    role: 'system',
                    content: 'Ты - талантливый мастер ролевых игр и рассказчик. Пиши на русском языке.'
                },
                {
                    role: 'user',
                    content: prompt
                }
            ],
            max_tokens: 2000,
            temperature: 0.8
        })
    });
    
    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error?.message || `HTTP ${response.status}`);
    }
    
    const data = await response.json();
    return data.choices[0]?.message?.content || 'Нет ответа';
}

// ===== Синхронизация мультиплеера =====
function startSync() {
    if (syncInterval) clearInterval(syncInterval);
    
    syncInterval = setInterval(() => {
        syncWithOtherPlayers();
    }, 2000);
    
    // Первая синхронизация сразу
    syncWithOtherPlayers();
}

function syncWithOtherPlayers() {
    const story = stories[currentStoryId];
    if (!story) return;
    
    // Обновляем lastSeen
    if (story.players[currentPlayerId]) {
        story.players[currentPlayerId].lastSeen = Date.now();
    }
    
    // Загружаем обновления от других игроков
    if (isOnlineMode) {
        syncWithServer();
    } else {
        const sharedStory = loadSharedStory(story.roomId);
        if (sharedStory) {
            mergeStoryData(story, sharedStory);
        }
    }
    
    saveToStorage();
    if (!isOnlineMode) {
        saveSharedStory(story);
    }
    
    // Проверяем, изменился ли лог (чтобы не мигал)
    const currentLogHash = JSON.stringify(story.log.map(e => e.timestamp));
    const currentPlayersHash = JSON.stringify(Object.keys(story.players).map(id => {
        const p = story.players[id];
        return `${id}-${p.ready}-${story.pendingActions[id] ? 1 : 0}`;
    }));
    
    // Обновляем только если что-то изменилось
    if (currentPlayersHash !== lastPlayersHash) {
        lastPlayersHash = currentPlayersHash;
        updatePlayersPanel();
    }
    
    if (currentLogHash !== lastLogHash) {
        lastLogHash = currentLogHash;
        renderGameLog();
    }
    
    updateInputState();
    
    document.getElementById('current-turn').textContent = story.currentTurn;
    document.getElementById('current-chapter').textContent = story.currentChapter;
}

function mergeStoryData(local, shared) {
    // Мержим игроков
    for (const [id, player] of Object.entries(shared.players)) {
        if (!local.players[id]) {
            local.players[id] = player;
        } else {
            // Обновляем только если shared новее
            if (player.lastSeen > (local.players[id].lastSeen || 0)) {
                local.players[id] = { ...local.players[id], ...player };
            }
        }
    }
    
    // Мержим действия
    for (const [id, action] of Object.entries(shared.pendingActions)) {
        if (!local.pendingActions[id]) {
            local.pendingActions[id] = action;
        }
    }
    
    // Мержим лог (берём более длинный или более новый)
    if (shared.log.length > local.log.length) {
        local.log = shared.log;
    }
    
    // Синхронизируем состояние
    if (shared.currentTurn > local.currentTurn) {
        local.currentTurn = shared.currentTurn;
        local.pendingActions = shared.pendingActions;
    }
    
    if (shared.currentChapter > local.currentChapter) {
        local.currentChapter = shared.currentChapter;
    }
    
    local.encyclopedia = { ...local.encyclopedia, ...shared.encyclopedia };
}

// ===== Хранилище =====
function saveToStorage() {
    localStorage.setItem('openworld-rpg-stories', JSON.stringify(stories));
    localStorage.setItem('openworld-rpg-api', JSON.stringify(apiSettings));
    localStorage.setItem('openworld-rpg-currentStory', currentStoryId);
    localStorage.setItem('openworld-rpg-currentPlayer', currentPlayerId);
}

function loadFromStorage() {
    try {
        const savedStories = localStorage.getItem('openworld-rpg-stories');
        if (savedStories) {
            stories = JSON.parse(savedStories);
        }
        
        const savedApi = localStorage.getItem('openworld-rpg-api');
        if (savedApi) {
            apiSettings = JSON.parse(savedApi);
        }
        
        currentStoryId = localStorage.getItem('openworld-rpg-currentStory');
        currentPlayerId = localStorage.getItem('openworld-rpg-currentPlayer');
        
        if (!currentPlayerId) {
            currentPlayerId = generateId();
        }
    } catch (e) {
        console.error('Error loading from storage:', e);
    }
}

// Shared storage для мультиплеера (через localStorage с общим ключом)
function saveSharedStory(story) {
    try {
        localStorage.setItem(`openworld-rpg-room-${story.roomId}`, JSON.stringify(story));
    } catch (e) {
        console.error('Error saving shared story:', e);
    }
}

function loadSharedStory(roomId) {
    try {
        const data = localStorage.getItem(`openworld-rpg-room-${roomId}`);
        return data ? JSON.parse(data) : null;
    } catch (e) {
        console.error('Error loading shared story:', e);
        return null;
    }
}

// ===== Онлайн мультиплеер через JSONBin (бесплатный сервис) =====
const JSONBIN_API = 'https://api.jsonbin.io/v3';
let jsonbinKey = '';

function setOnlineMode(enabled, apiKey = '') {
    isOnlineMode = enabled;
    jsonbinKey = apiKey;
    if (apiKey) {
        localStorage.setItem('openworld-rpg-jsonbin-key', apiKey);
    }
}

async function createOnlineRoom(story) {
    if (!jsonbinKey) {
        showNotification('Введите JSONBin API ключ для онлайн игры!', 'error');
        return null;
    }
    
    try {
        const response = await fetch(`${JSONBIN_API}/b`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Master-Key': jsonbinKey,
                'X-Bin-Name': `rpg-room-${story.roomId}`
            },
            body: JSON.stringify(story)
        });
        
        if (!response.ok) throw new Error('Не удалось создать комнату');
        
        const data = await response.json();
        story.onlineBinId = data.metadata.id;
        saveToStorage();
        
        return data.metadata.id;
    } catch (error) {
        showNotification('Ошибка создания онлайн комнаты: ' + error.message, 'error');
        return null;
    }
}

async function syncWithServer() {
    const story = stories[currentStoryId];
    if (!story || !story.onlineBinId || !jsonbinKey) return;
    
    try {
        // Получаем данные с сервера
        const response = await fetch(`${JSONBIN_API}/b/${story.onlineBinId}/latest`, {
            headers: {
                'X-Master-Key': jsonbinKey
            }
        });
        
        if (response.ok) {
            const data = await response.json();
            const serverStory = data.record;
            
            // Мержим данные
            mergeStoryData(story, serverStory);
            
            // Обновляем на сервере наши изменения
            story.players[currentPlayerId].lastSeen = Date.now();
            
            await fetch(`${JSONBIN_API}/b/${story.onlineBinId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Master-Key': jsonbinKey
                },
                body: JSON.stringify(story)
            });
        }
    } catch (error) {
        console.error('Sync error:', error);
    }
}

async function joinOnlineRoom(roomCode) {
    if (!jsonbinKey) {
        showNotification('Введите JSONBin API ключ!', 'error');
        return null;
    }
    
    try {
        // roomCode = binId
        const response = await fetch(`${JSONBIN_API}/b/${roomCode}/latest`, {
            headers: {
                'X-Master-Key': jsonbinKey
            }
        });
        
        if (!response.ok) throw new Error('Комната не найдена');
        
        const data = await response.json();
        return data.record;
    } catch (error) {
        showNotification('Ошибка подключения: ' + error.message, 'error');
        return null;
    }
}

// ===== Утилиты =====
function generateId() {
    return Math.random().toString(36).substr(2, 9) + Date.now().toString(36);
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatTime(timestamp) {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function showNotification(message, type = 'info') {
    const container = document.getElementById('notifications');
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    container.appendChild(notification);
    
    setTimeout(() => {
        notification.remove();
    }, 4000);
}

// Закрытие модальных окон по клику вне
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal')) {
        e.target.classList.add('hidden');
    }
});

// Горячие клавиши
document.addEventListener('keydown', (e) => {
    // Enter для отправки действия
    if (e.key === 'Enter' && e.ctrlKey) {
        const actionInput = document.getElementById('player-action');
        if (document.activeElement === actionInput && !actionInput.disabled) {
            submitAction();
        }
    }
    
    // Escape для закрытия модальных окон
    if (e.key === 'Escape') {
        document.querySelectorAll('.modal:not(.hidden)').forEach(modal => {
            modal.classList.add('hidden');
        });
    }
});
