
const http = require("http");
const WebSocket = require("ws");

const server = http.createServer((req, res) => {
    res.writeHead(200);
    res.end("ASU Chess multiplayer server is running.");
});

const wss = new WebSocket.Server({ server });
const rooms = new Map();

function send(ws, data) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data));
    }
}

function makeRoomCode() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function getRoomCode() {
    let code;

    do {
        code = makeRoomCode();
    } while (rooms.has(code));

    return code;
}

function broadcastBughouse(room, data, excluded = null) {
    Object.values(room.players).forEach(player => {
        if (player && player !== excluded) {
            send(player, data);
        }
    });
}

function getBughouseSeat(room, ws) {
    for (const [seat, player] of Object.entries(room.players)) {
        if (player === ws) {
            return seat;
        }
    }

    return null;
}

function getSeatInfo(seat) {
    const seats = {
        boardAWhite: {
            board: "A",
            color: "white",
            team: "gold"
        },
        boardABlack: {
            board: "A",
            color: "black",
            team: "maroon"
        },
        boardBWhite: {
            board: "B",
            color: "white",
            team: "maroon"
        },
        boardBBlack: {
            board: "B",
            color: "black",
            team: "gold"
        }
    };

    return seats[seat];
}

wss.on("connection", (ws) => {

    ws.roomCode = null;
    ws.color = null;
    ws.gameType = null;

    ws.on("message", (message) => {

        try {

            const data = JSON.parse(message.toString());

            // ==================================
            // REGULAR CHESS: CREATE ROOM
            // ==================================

            if (data.type === "create") {

                const code = getRoomCode();

                rooms.set(code, {
                    gameType: "chess",
                    players: {
                        gold: ws,
                        maroon: null
                    },
                    turn: "gold"
                });

                ws.roomCode = code;
                ws.color = "gold";
                ws.gameType = "chess";

                send(ws, {
                    type: "created",
                    roomCode: code,
                    color: "gold"
                });

                return;
            }

            // ==================================
            // REGULAR CHESS: JOIN ROOM
            // ==================================

            if (data.type === "join") {

                const code = String(data.roomCode || "").toUpperCase();
                const room = rooms.get(code);

                if (!room || room.gameType !== "chess") {
                    send(ws, {
                        type: "error",
                        message: "Chess room not found."
                    });
                    return;
                }

                if (room.players.maroon) {
                    send(ws, {
                        type: "error",
                        message: "Room is full."
                    });
                    return;
                }

                room.players.maroon = ws;

                ws.roomCode = code;
                ws.color = "maroon";
                ws.gameType = "chess";

                send(ws, {
                    type: "joined",
                    roomCode: code,
                    color: "maroon"
                });

                send(room.players.gold, {
                    type: "opponentJoined"
                });

                return;
            }

            // ==================================
            // BUGHOUSE: CREATE ROOM
            // ==================================

            if (data.type === "createBughouse") {

                const code = getRoomCode();

                const room = {
                    gameType: "bughouse",

                    players: {
                        boardAWhite: ws,
                        boardABlack: null,
                        boardBWhite: null,
                        boardBBlack: null
                    },

                    turns: {
                        A: "white",
                        B: "white"
                    }
                };

                rooms.set(code, room);

                ws.roomCode = code;
                ws.gameType = "bughouse";

                const info = getSeatInfo("boardAWhite");

                send(ws, {
                    type: "bughouseCreated",
                    roomCode: code,
                    seat: "boardAWhite",
                    board: info.board,
                    color: info.color,
                    team: info.team
                });

                return;
            }

            // ==================================
            // BUGHOUSE: JOIN ROOM
            // ==================================

            if (data.type === "joinBughouse") {

                const code = String(data.roomCode || "").toUpperCase();
                const room = rooms.get(code);

                if (!room || room.gameType !== "bughouse") {
                    send(ws, {
                        type: "error",
                        message: "Bughouse room not found."
                    });
                    return;
                }

                const availableSeats = [
                    "boardABlack",
                    "boardBWhite",
                    "boardBBlack"
                ];

                const seat = availableSeats.find(
                    seat => room.players[seat] === null
                );

                if (!seat) {
                    send(ws, {
                        type: "error",
                        message: "Bughouse room is full."
                    });
                    return;
                }

                room.players[seat] = ws;

                ws.roomCode = code;
                ws.gameType = "bughouse";

                const info = getSeatInfo(seat);

                send(ws, {
                    type: "bughouseJoined",
                    roomCode: code,
                    seat: seat,
                    board: info.board,
                    color: info.color,
                    team: info.team
                });

                broadcastBughouse(room, {
                    type: "bughousePlayerJoined",
                    seat: seat,
                    board: info.board,
                    color: info.color,
                    team: info.team
                }, ws);

                const allConnected = Object.values(room.players).every(
                    player => player !== null
                );

                if (allConnected) {
                    broadcastBughouse(room, {
                        type: "bughouseReady"
                    });
                }

                return;
            }

            // ==================================
            // FIND CURRENT ROOM
            // ==================================

            const room = rooms.get(ws.roomCode);

            if (!room) {
                return;
            }

            // ==================================
            // REGULAR CHESS: MOVE
            // ==================================

            if (data.type === "move" && room.gameType === "chess") {

                if (room.players[ws.color] !== ws) {
                    return;
                }

                if (room.turn !== ws.color) {
                    send(ws, {
                        type: "error",
                        message: "It is not your turn."
                    });
                    return;
                }

                const opponent =
                    room.players[
                        ws.color === "gold" ? "maroon" : "gold"
                    ];

                if (!opponent) return;

                send(opponent, {
                    type: "move",
                    color: ws.color,
                    fromRow: data.fromRow,
                    fromCol: data.fromCol,
                    toRow: data.toRow,
                    toCol: data.toCol,
                    promotion: data.promotion || null
                });

                room.turn =
                    ws.color === "gold" ? "maroon" : "gold";

                return;
            }

            // ==================================
            // BUGHOUSE: NORMAL MOVE
            // ==================================

            if (
                data.type === "bughouseMove"
                && room.gameType === "bughouse"
            ) {

                const seat = getBughouseSeat(room, ws);

                if (!seat) return;

                const info = getSeatInfo(seat);

                const board = String(data.board || "").toUpperCase();

                if (board !== info.board) {
                    send(ws, {
                        type: "error",
                        message: "You cannot move on that board."
                    });
                    return;
                }

                if (room.turns[board] !== info.color) {
                    send(ws, {
                        type: "error",
                        message: "It is not your turn."
                    });
                    return;
                }

                const values = [
                    data.fromRow,
                    data.fromCol,
                    data.toRow,
                    data.toCol
                ];

                if (!values.every(
                    value => Number.isInteger(value)
                        && value >= 0
                        && value <= 7
                )) {
                    send(ws, {
                        type: "error",
                        message: "Invalid move coordinates."
                    });
                    return;
                }

                broadcastBughouse(room, {
                    type: "bughouseMove",
                    board: board,
                    color: info.color,
                    fromRow: data.fromRow,
                    fromCol: data.fromCol,
                    toRow: data.toRow,
                    toCol: data.toCol,
                    promotion: data.promotion || null
                }, ws);

                room.turns[board] =
                    info.color === "white" ? "black" : "white";

                return;
            }

            // ==================================
            // BUGHOUSE: DROP FROM POCKET
            // ==================================

            if (
                data.type === "bughouseDrop"
                && room.gameType === "bughouse"
            ) {

                const seat = getBughouseSeat(room, ws);

                if (!seat) return;

                const info = getSeatInfo(seat);

                const board = String(data.board || "").toUpperCase();

                if (board !== info.board) {
                    send(ws, {
                        type: "error",
                        message: "You cannot drop on that board."
                    });
                    return;
                }

                if (room.turns[board] !== info.color) {
                    send(ws, {
                        type: "error",
                        message: "It is not your turn."
                    });
                    return;
                }

                const row = data.row;
                const col = data.col;
                const piece = String(data.piece || "").toLowerCase();

                if (
                    !Number.isInteger(row)
                    || !Number.isInteger(col)
                    || row < 0
                    || row > 7
                    || col < 0
                    || col > 7
                    || !["pawn", "knight", "bishop", "rook", "queen"].includes(piece)
                ) {
                    send(ws, {
                        type: "error",
                        message: "Invalid drop."
                    });
                    return;
                }

                broadcastBughouse(room, {
                    type: "bughouseDrop",
                    board: board,
                    color: info.color,
                    piece: piece,
                    row: row,
                    col: col
                }, ws);

                room.turns[board] =
                    info.color === "white" ? "black" : "white";

                return;
            }

            // ==================================
            // REGULAR CHESS: RESIGN / GAME OVER
            // ==================================

            if (
                (data.type === "resign" || data.type === "gameOver")
                && room.gameType === "chess"
            ) {

                const opponent =
                    room.players[
                        ws.color === "gold" ? "maroon" : "gold"
                    ];

                if (opponent) {
                    send(opponent, {
                        type: data.type,
                        color: ws.color
                    });
                }
            }

        } catch (error) {

            console.error(error);

            send(ws, {
                type: "error",
                message: "Invalid message."
            });
        }
    });

    // ==================================
    // DISCONNECT
    // ==================================

    ws.on("close", () => {

        const room = rooms.get(ws.roomCode);

        if (!room) return;

        if (room.gameType === "chess") {

            const opponent =
                room.players[
                    ws.color === "gold" ? "maroon" : "gold"
                ];

            if (opponent) {
                send(opponent, {
                    type: "opponentDisconnected"
                });
            }

            rooms.delete(ws.roomCode);

            return;
        }

        if (room.gameType === "bughouse") {

            const seat = getBughouseSeat(room, ws);

            if (seat) {
                room.players[seat] = null;

                broadcastBughouse(room, {
                    type: "bughousePlayerDisconnected",
                    seat: seat
                });
            }
        }
    });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
    console.log("ASU Chess server running on port " + PORT);
});
