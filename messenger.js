const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');




const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});



// В самом начале файла, после const users = new Map();
const bannedUsers = new Map(); // username -> { reason, bannedAt, bannedBy }
const ADMIN_USERNAME = 'Gleb_ter'; // Имя администратора

// Раздача статических файлов
app.use(express.static('public'));

// Хранилище данных
const users = new Map();
const messages = [];
const MAX_MESSAGES = 100;

// Комнаты
const rooms = {
  'general': { 
    name: 'Общий чат', 
    users: new Set(), 
    messages: [],
    icon: '💬'
  },
  'random': { 
    name: 'Случайный', 
    users: new Set(), 
    messages: [],
    icon: '🎲'
  },
  'tech': { 
    name: 'Техподдержка', 
    users: new Set(), 
    messages: [],
    icon: '💻'
  }
};

// Генерация аватара
function getRandomAvatar() {
  const avatars = ['📱', '📞', '☎️', '📟', '💻', '🎧', '🔊', '📡', '🤖', '👤'];
  return avatars[Math.floor(Math.random() * avatars.length)];
}

// Создание системного сообщения
function createSystemMessage(text, roomId = 'general') {
  return {
    id: Date.now(),
    type: 'system',
    text: text,
    username: 'SYSTEM',
    avatar: '🤖',
    timestamp: new Date().toLocaleTimeString(),
    room: roomId
  };
}

// Добавление сообщения в комнату
function addMessageToRoom(roomId, message) {
  if (!rooms[roomId]) return;
  rooms[roomId].messages.push(message);
  if (rooms[roomId].messages.length > MAX_MESSAGES) {
    rooms[roomId].messages.shift();
  }
}

// Обновление списка пользователей в комнате
function updateUsersInRoom(roomId) {
  if (!rooms[roomId]) return;
  
  const usersInRoom = [];
  rooms[roomId].users.forEach(socketId => {
    const user = users.get(socketId);
    if (user) {
      usersInRoom.push({
        id: user.id,
        username: user.username,
        avatar: user.avatar
      });
    }
  });
  
  io.to(roomId).emit('users_in_room', {
    roomId,
    users: usersInRoom,
    count: usersInRoom.length
  });
}

io.on('connection', (socket) => {
  console.log(`🔌 Новое подключение: ${socket.id}`);

  // Регистрация пользователя
  socket.on('register', (username) => {
    if (!username || username.trim() === '') {
      username = `User_${Math.floor(Math.random() * 1000)}`;
    }
    
    const userData = {
      id: socket.id,
      username: username.trim(),
      avatar: getRandomAvatar(),
      currentRoom: 'general',
      joinedAt: new Date().toISOString()
    };
    
    users.set(socket.id, userData);
    
    // Добавляем в общую комнату
    socket.join('general');
    rooms['general'].users.add(socket.id);
    
    // Отправляем пользователю его данные
    socket.emit('registered', userData);
    
    // Отправляем историю сообщений комнаты
    socket.emit('room_history', {
      roomId: 'general',
      messages: rooms['general'].messages
    });
    
    // Отправляем список комнат
    const roomsList = Object.keys(rooms).map(key => ({
      id: key,
      name: rooms[key].name,
      usersCount: rooms[key].users.size,
      icon: rooms[key].icon
    }));
    socket.emit('rooms_list', roomsList);
    
    // Приветственное сообщение
    const welcomeMsg = createSystemMessage(`${userData.username} присоединился к Super Telephone!`, 'general');
    addMessageToRoom('general', welcomeMsg);
    io.to('general').emit('new_message', welcomeMsg);
    
    // Обновляем список пользователей
    updateUsersInRoom('general');
    
    console.log(`✅ Зарегистрирован: ${userData.username}`);
  });
  
  // Отправка сообщения
  socket.on('send_message', (data) => {
    const user = users.get(socket.id);
    if (!user) return;
    // В обработчике socket.on('send_message', ...) добавьте проверку на команды
socket.on('send_message', (data) => {
    const user = users.get(socket.id);
    if (!user) return;
    
    const { text, roomId } = data;
    if (!text || text.trim() === '') return;
    
    const targetRoom = roomId || user.currentRoom;
    
    // 👑 СИСТЕМНЫЕ КОМАНДЫ (только для админа)
    if (text.trim().startsWith('/')) {
        const parts = text.trim().split(' ');
        const command = parts[0].toLowerCase();
        
        // Команда /ban
        if (command === '/ban' && user.username === 'Gleb_ter') {
            if (parts.length < 2) {
                const errorMsg = createSystemMessage('❌ Использование: /ban [username] [причина]', targetRoom);
                socket.emit('new_message', errorMsg);
                return;
            }
            
            const targetUsername = parts[1];
            const reason = parts.slice(2).join('banned ') || 'Нарушение правил';
            
            // Находим пользователя для бана
            let targetUser = null;
            let targetSocketId = null;
            
            for (const [socketId, userData] of users.entries()) {
                if (userData.username.toLowerCase() === targetUsername.toLowerCase()) {
                    targetUser = userData;
                    targetSocketId = socketId;
                    break;
                }
            }
            
            if (!targetUser) {
                const errorMsg = createSystemMessage(`❌ Пользователь "${targetUsername}" не найден`, targetRoom);
                socket.emit('new_message', errorMsg);
                return;
            }
            
            if (targetUser.username === 'Gleb_ter') {
                const errorMsg = createSystemMessage('❌ Нельзя забанить администратора!', targetRoom);
                socket.emit('new_message', errorMsg);
                return;
            }
            
            // Баним пользователя
            const banInfo = {
                username: targetUser.username,
                reason: reason,
                bannedBy: user.username,
                bannedAt: new Date().toLocaleString(),
                socketId: targetSocketId
            };
            
            bannedUsers.set(targetUser.username.toLowerCase(), banInfo);
            
            // Сообщение всем о бане
            const banMessage = createSystemMessage(
                `🔨 ${targetUser.username} был забанен администратором ${user.username}. Причина: ${reason}`,
                targetRoom
            );
            
            // Отправляем сообщение во все комнаты
            Object.keys(rooms).forEach(roomId => {
                addMessageToRoom(roomId, banMessage);
                io.to(roomId).emit('new_message', banMessage);
            });
            
            // Отключаем забаненного пользователя
            const targetSocket = io.sockets.sockets.get(targetSocketId);
            if (targetSocket) {
                targetSocket.emit('you_are_banned', {
                    reason: reason,
                    bannedBy: user.username,
                    bannedAt: banInfo.bannedAt
                });
                targetSocket.disconnect(true);
            }
            
            // Удаляем из списка пользователей
            users.delete(targetSocketId);
            
            // Удаляем из всех комнат
            Object.keys(rooms).forEach(roomId => {
                if (rooms[roomId].users.has(targetSocketId)) {
                    rooms[roomId].users.delete(targetSocketId);
                    updateUsersInRoom(roomId);
                }
            });
            

            
            console.log(`🔨 ${user.username} забанил ${targetUser.username} (${reason})`);
            return;
        }
        
        // Команда /unban
        if (command === '/unban' && user.username === 'Gleb_ter') {
            if (parts.length < 2) {
                const errorMsg = createSystemMessage('❌ Использование: /unban [username]', targetRoom);
                socket.emit('new_message', errorMsg);
                return;
            }
            
            const targetUsername = parts[1].toLowerCase();
            
            if (bannedUsers.has(targetUsername)) {
                bannedUsers.delete(targetUsername);
                const unbanMsg = createSystemMessage(`✅ ${targetUsername} был разбанен администратором ${user.username}`, targetRoom);
                
                Object.keys(rooms).forEach(roomId => {
                    addMessageToRoom(roomId, unbanMsg);
                    io.to(roomId).emit('new_message', unbanMsg);
                });
                
                console.log(`✅ ${user.username} разбанил ${targetUsername}`);
            } else {
                const errorMsg = createSystemMessage(`❌ Пользователь "${targetUsername}" не найден в списке забаненных`, targetRoom);
                socket.emit('new_message', errorMsg);
            }
            return;
        }
        
        // Команда /banlist
        if (command === '/banlist' && user.username === 'Gleb_ter') {
            if (bannedUsers.size === 0) {
                const msg = createSystemMessage('📋 Список забаненных пуст', targetRoom);
                socket.emit('new_message', msg);
                return;
            }
            
            let banList = '📋 Забаненные пользователи:\n';
            for (const [username, info] of bannedUsers.entries()) {
                banList += `\n🔨 ${info.username} - Причина: ${info.reason} (Забанил: ${info.bannedBy}, ${info.bannedAt})`;
            }
            
            const msg = createSystemMessage(banList, targetRoom);
            socket.emit('new_message', msg);
            return;
        }
        
        // Команда /help
        if (command === '/help' && user.username === 'Gleb_ter') {
            const helpMsg = createSystemMessage(
                '📚 Команды администратора:\n' +
                '/ban [username] [причина] - Забанить пользователя\n' +
                '/unban [username] - Разбанить пользователя\n' +
                '/banlist - Показать список забаненных\n' +
                '/clear - Очистить историю чата\n' +
                '/kick [username] - Кикнуть пользователя\n' +
                '/mute [username] - Замутить пользователя',
                targetRoom
            );
            socket.emit('new_message', helpMsg);
            return;
        }
        
        // Команда /kick
        if (command === '/kick' && user.username === 'Gleb_ter') {
            if (parts.length < 2) {
                const errorMsg = createSystemMessage('❌ Использование: /kick [username]', targetRoom);
                socket.emit('new_message', errorMsg);
                return;
            }
            
            const targetUsername = parts[1];
            let targetSocketId = null;
            
            for (const [socketId, userData] of users.entries()) {
                if (userData.username.toLowerCase() === targetUsername.toLowerCase()) {
                    targetSocketId = socketId;
                    break;
                }
            }
            
            if (targetSocketId) {
                const targetSocket = io.sockets.sockets.get(targetSocketId);
                if (targetSocket) {
                    targetSocket.emit('you_are_kicked', {
                        reason: parts.slice(2).join(' ') || 'Нарушение правил',
                        kickedBy: user.username
                    });
                    targetSocket.disconnect(true);
                    
                    const kickMsg = createSystemMessage(`👢 ${targetUsername} был кикнут администратором ${user.username}`, targetRoom);
                    io.to(targetRoom).emit('new_message', kickMsg);
                }
            } else {
                const errorMsg = createSystemMessage(`❌ Пользователь "${targetUsername}" не найден`, targetRoom);
                socket.emit('new_message', errorMsg);
            }
            return;
        }
        
        // Команда /mute (заглушка)
        if (command === '/mute' && user.username === 'Gleb_ter') {
            const errorMsg = createSystemMessage('⏳ Функция мута в разработке', targetRoom);
            socket.emit('new_message', errorMsg);
            return;
        }
    }
    
    // Если это не команда - отправляем обычное сообщение
    const message = {
        id: Date.now(),
        type: 'user',
        text: text.trim(),
        username: user.username,
        avatar: user.avatar,
        userId: socket.id,
        timestamp: new Date().toLocaleTimeString(),
        room: targetRoom
    };
    
    addMessageToRoom(targetRoom, message);
    io.to(targetRoom).emit('new_message', message);
    
    console.log(`💬 [${targetRoom}] ${user.username}: ${message.text}`);
});
    // В обработчике send_message добавьте:
socket.on('send_message', (data) => {
    const user = users.get(socket.id);
    if (!user) return;
    
    const { text, roomId } = data;
    if (!text || text.trim() === '') return;
    
    const targetRoom = roomId || user.currentRoom;
    
    // Проверка на системные команды
    if (text.trim().toLowerCase() === '/clear' && user.username === 'Gleb_ter') {
        rooms[targetRoom].messages = [];
        const clearMsg = createSystemMessage('🗑️ Администратор очистил историю сообщений', targetRoom);
        addMessageToRoom(targetRoom, clearMsg);
        io.to(targetRoom).emit('new_message', clearMsg);
        io.to(targetRoom).emit('history_cleared', { roomId: targetRoom });
        return;
    }
    
    // Обычное сообщение
    const message = {
        id: Date.now(),
        type: 'user',
        text: text.trim(),
        username: user.username,
        avatar: user.avatar,
        userId: socket.id,
        timestamp: new Date().toLocaleTimeString(),
        room: targetRoom
    };
    
    addMessageToRoom(targetRoom, message);
    io.to(targetRoom).emit('new_message', message);
});
    const { text, roomId } = data;
    if (!text || text.trim() === '') return;
    
    const targetRoom = roomId || user.currentRoom;
    
    const message = {
      id: Date.now(),
      type: 'user',
      text: text.trim(),
      username: user.username,
      avatar: user.avatar,
      userId: socket.id,
      timestamp: new Date().toLocaleTimeString(),
      room: targetRoom
    };
    
    addMessageToRoom(targetRoom, message);
    io.to(targetRoom).emit('new_message', message);
    
    console.log(`💬 [${targetRoom}] ${user.username}: ${message.text}`);
  });
  
  // Крик
  socket.on('send_scream', (data) => {
    const user = users.get(socket.id);
    if (!user) return;
    
    if (!data.text || data.text.trim() === '') return;
    
    const screamMessage = {
      id: Date.now(),
      type: 'scream',
      text: `🔊🔊🔊 КРИК: ${data.text.toUpperCase()} !!! 🔊🔊🔊`,
      username: user.username,
      avatar: '📢',
      userId: socket.id,
      timestamp: new Date().toLocaleTimeString(),
      isScream: true
    };
    
    // Отправляем крик во все комнаты
    Object.keys(rooms).forEach(roomId => {
      const roomMsg = { ...screamMessage, room: roomId };
      addMessageToRoom(roomId, roomMsg);
      io.to(roomId).emit('new_message', roomMsg);
    });
    
    console.log(`📢 КРИК от ${user.username}: ${data.text}`);
  });
  
  // Приватное сообщение
  socket.on('private_message', (data) => {
    const sender = users.get(socket.id);
    if (!sender) return;
    
    const targetSocket = io.sockets.sockets.get(data.targetId);
    if (targetSocket) {
      const privateMsg = {
        id: Date.now(),
        type: 'private',
        text: `🔒 ${data.text}`,
        username: sender.username,
        avatar: sender.avatar,
        timestamp: new Date().toLocaleTimeString(),
        isPrivate: true
      };
      
      targetSocket.emit('private_message', privateMsg);
      socket.emit('private_message_sent', { 
        ...privateMsg, 
        to: users.get(data.targetId)?.username 
      });
    } else {
      socket.emit('error_message', 'Пользователь не найден');
    }
  });
  
  // Смена комнаты
  socket.on('change_room', (newRoomId) => {
    const user = users.get(socket.id);
    if (!user || !rooms[newRoomId]) return;
    
    const oldRoom = user.currentRoom;
    
    // Покидаем старую комнату
    socket.leave(oldRoom);
    rooms[oldRoom].users.delete(socket.id);
    updateUsersInRoom(oldRoom);
    
    // Входим в новую комнату
    socket.join(newRoomId);
    rooms[newRoomId].users.add(socket.id);
    user.currentRoom = newRoomId;
    
    // Отправляем историю новой комнаты
    socket.emit('room_history', {
      roomId: newRoomId,
      messages: rooms[newRoomId].messages
    });
    
    // Обновляем список пользователей в новой комнате
    updateUsersInRoom(newRoomId);
    
    // Оповещаем о смене комнаты
    const changeMsg = createSystemMessage(`${user.username} перешел в комнату "${rooms[newRoomId].name}"`, newRoomId);
    addMessageToRoom(newRoomId, changeMsg);
    io.to(newRoomId).emit('new_message', changeMsg);
    
    console.log(`🔄 ${user.username} перешел из ${oldRoom} в ${newRoomId}`);
  });
  
  // Печатает
  socket.on('typing', (isTyping) => {
    const user = users.get(socket.id);
    if (!user) return;
    
    socket.to(user.currentRoom).emit('user_typing', {
      username: user.username,
      isTyping: isTyping,
      room: user.currentRoom
    });
  });
  
  // Отключение
  socket.on('disconnect', () => {
    const user = users.get(socket.id);
    if (user) {
      // Удаляем из всех комнат
      Object.keys(rooms).forEach(roomId => {
        if (rooms[roomId].users.has(socket.id)) {
          rooms[roomId].users.delete(socket.id);
          updateUsersInRoom(roomId);
          
          const leaveMsg = createSystemMessage(`${user.username} покинул чат`, roomId);
          addMessageToRoom(roomId, leaveMsg);
          io.to(roomId).emit('new_message', leaveMsg);
        }
      });
      
      users.delete(socket.id);
      console.log(`❌ Отключился: ${user.username}`);
    }
  });
});

// API статистики
app.get('/api/stats', (req, res) => {
  const roomsStats = {};
  Object.keys(rooms).forEach(key => {
    roomsStats[key] = {
      name: rooms[key].name,
      users: rooms[key].users.size,
      messages: rooms[key].messages.length
    };
  });
  
  res.json({
    totalUsers: users.size,
    rooms: roomsStats,
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

// Главная страница
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});



// Запуск сервера
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0'; // замените на ваш IP-адрес



server.listen(PORT, HOST, () => {
  console.log(`Сервер запущен на http://${HOST}:${PORT}`);
});