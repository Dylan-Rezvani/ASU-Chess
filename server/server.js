const http = require("http");
const WebSocket = require("ws");

const server = http.createServer((req, res) => {
    res.writeHead(200);
    res.end("ASU Chess multiplayer server is running.");
});

const wss = new WebSocket.Server({ server });
const rooms = new Map();

function send(ws, data) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data));
    }
}

function makeRoomCode() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

wss.on("connection", (ws) => {
    ws.roomCode = null;
    ws.color = null;

    ws.on("message", (message) => {
        try {
            const data = JSON.parse(message.toString());

            if (data.type === "create") {
                let code;

                do {
                    code = makeRoomCode();
                } while (rooms.has(code));

                rooms.set(code, {
                    players: { gold: ws, maroon: null },
                    turn: "gold"
                });

                ws.roomCode = code;
                ws.color = "gold";

                send(ws, {
                    type: "created",
                    roomCode: code,
                    color: "gold"
                });

                return;
            }

            if (data.type === "join") {
                const code = String(data.roomCode || "").toUpperCase();
                const room = rooms.get(code);

                if (!room) {
                    send(ws, { type: "error", message: "Room not found." });
                    return;
                }

                if (room.players.maroon) {
                    send(ws, { type: "error", message: "Room is full." });
                    return;
                }

                room.players.maroon = ws;
                ws.roomCode = code;
                ws.color = "maroon";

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

            const room = rooms.get(ws.roomCode);

            if (!room) return;

            if (data.type === "move") {
                if (room.players[ws.color] !== ws) return;

                if (room.turn !== ws.color) {
                    send(ws, {
                        type: "error",
                        message: "It is not your turn."
                    });
                    return;
                }

                const opponent =
                    room.players[ws.color === "gold" ? "maroon" : "gold"];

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

                room.turn = ws.color === "gold" ? "maroon" : "gold";
                return;
            }

            if (data.type === "resign" || data.type === "gameOver") {
                const opponent =
                    room.players[ws.color === "gold" ? "maroon" : "gold"];

                if (opponent) {
                    send(opponent, {
                        type: data.type,
                        color: ws.color
                    });
                }
            }

        } catch (error) {
            send(ws, {
                type: "error",
                message: "Invalid message."
            });
        }
    });

    ws.on("close", () => {
        const room = rooms.get(ws.roomCode);

        if (!room) return;

        const opponent =
            room.players[ws.color === "gold" ? "maroon" : "gold"];

        if (opponent) {
            send(opponent, { type: "opponentDisconnected" });
        }

        rooms.delete(ws.roomCode);
    });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
    console.log("ASU Chess server running on port " + PORT);
});
