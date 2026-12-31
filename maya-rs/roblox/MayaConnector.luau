--!strict
--[[
	MayaConnector.luau
	Taruh di ServerScriptService (server-side ONLY).
	Aktifkan "Allow HTTP Requests" di Experience Settings -> Security.
	Simpan secret key di Creator Hub -> Secrets Store dengan nama "MayaConnectorKey"
	(jangan pernah hardcode key di script yang di-commit).
]]

local HttpService = game:GetService("HttpService")

export type Field = {
	name: string,
	value: string,
	inline: boolean?,
}

export type EventPayload = {
	eventType: string?,
	title: string,
	description: string?,
	playerName: string?,
	playerId: string?,
	serverId: string?,
	thumbnailUrl: string?,
	color: number?,
	fields: { Field }?,
}

export type Config = {
	EndpointUrl: string, -- contoh: "https://<domain-maya>/api/connectors/ingest/conn_xxxxxxxxxxxx"
	SecretName: string?, -- default: "MayaConnectorKey" (Roblox Secrets Store)
	Enabled: boolean?,
}

local MayaConnector = {}
MayaConnector.__index = MayaConnector

export type Connector = typeof(setmetatable({} :: {
	_endpoint: string,
	_secretName: string,
	_enabled: boolean,
}, MayaConnector))

function MayaConnector.new(config: Config): Connector
	return setmetatable({
		_endpoint = config.EndpointUrl,
		_secretName = config.SecretName or "MayaConnectorKey",
		_enabled = if config.Enabled == nil then true else config.Enabled,
	}, MayaConnector)
end

function MayaConnector:SendAsync(payload: EventPayload): boolean
	if not self._enabled then
		return false
	end

	local body = {
		eventType = payload.eventType or "activity",
		title = payload.title,
		description = payload.description,
		playerName = payload.playerName,
		playerId = payload.playerId,
		serverId = payload.serverId or (if game.JobId ~= "" then game.JobId else "studio"),
		thumbnailUrl = payload.thumbnailUrl,
		color = payload.color,
		fields = payload.fields,
	}

	local secretOk, secret = pcall(function()
		return HttpService:GetSecret(self._secretName)
	end)
	if not secretOk then
		warn(`[MayaConnector] Secret "{self._secretName}" tidak ditemukan di Creator Hub Secrets Store`)
		return false
	end

	local ok, response = pcall(function()
		return HttpService:RequestAsync({
			Url = self._endpoint,
			Method = "POST",
			Headers = {
				["Content-Type"] = "application/json",
				["X-Maya-Key"] = secret,
			},
			Body = HttpService:JSONEncode(body),
		})
	end)

	if not ok then
		warn("[MayaConnector] Gagal mengirim HTTP request:", response)
		return false
	end
	if not response.Success then
		warn(`[MayaConnector] HTTP {response.StatusCode}: {response.StatusMessage}`)
	end
	return response.Success
end

--- Non-blocking fire-and-forget helper agar tidak menahan loop gameplay
function MayaConnector:Emit(payload: EventPayload)
	task.spawn(function()
		self:SendAsync(payload)
	end)
end

function MayaConnector:PlayerJoined(player: Player, extra: string?)
	self:Emit({
		eventType = "player_join",
		title = `{player.DisplayName} masuk ke server`,
		description = extra,
		playerName = player.Name,
		playerId = tostring(player.UserId),
		color = 0x22C55E,
	})
end

function MayaConnector:Achievement(player: Player, badgeTitle: string, detail: string?)
	self:Emit({
		eventType = "achievement",
		title = `{player.DisplayName} membuka: {badgeTitle}`,
		description = detail,
		playerName = player.Name,
		playerId = tostring(player.UserId),
		color = 0xF59E0B,
	})
end

return MayaConnector
