package model

type ChannelType string

const (
	IMDirect ChannelType = "im_direct"
	IMGroup  ChannelType = "im_group"
)

type Agent struct {
	AgentID   string `json:"agent_id"`
	CreatedAt int64  `json:"created_at"`
}

// Channel is one agent's subscription; subscribers to a source conversation share ChannelID.
type Channel struct {
	AgentID        string      `json:"agent_id"`
	ChannelID      string      `json:"channel_id"`
	ChannelType    ChannelType `json:"channel_type"`
	ConversationID string      `json:"conversation_id"`
	CreatedAt      int64       `json:"created_at"`
}

type Source struct {
	ChannelType    ChannelType `json:"channel_type"`
	ConversationID string      `json:"conversation_id"`
}

type SubscribeInput struct {
	Source
	AgentIDs []string `json:"agent_ids"`
}

type SubscriptionResult struct {
	ChannelID string    `json:"channel_id"`
	Channels  []Channel `json:"channels"`
}

type MentionedParticipant struct {
	ParticipantID string `json:"participant_id"`
	Kind          string `json:"kind"`
	Name          string `json:"name"`
}

type Message struct {
	Source
	MessageID             string                 `json:"message_id"`
	MessageSeq            int64                  `json:"message_seq"`
	ConversationTitle     *string                `json:"conversation_title,omitempty"`
	SenderID              string                 `json:"sender_id"`
	SenderKind            string                 `json:"sender_kind"`
	SenderName            string                 `json:"sender_name,omitempty"`
	Content               string                 `json:"content"`
	MentionedAgentIDs     []string               `json:"mentioned_agent_ids"`
	MentionedParticipants []MentionedParticipant `json:"mentioned_participants,omitempty"`
	QuotedMessageID       *string                `json:"quoted_message_id"`
	CreatedAt             int64                  `json:"created_at"`
}

// Delivery is the envelope accepted by an Agent adapter, not a model execution result.
type Delivery struct {
	AgentID   string  `json:"agent_id"`
	ChannelID string  `json:"channel_id"`
	Message   Message `json:"message"`
}

type MessageResult struct {
	ChannelID      string   `json:"channel_id,omitempty"`
	QueuedAgentIDs []string `json:"queued_agent_ids"`
}

type ServiceError struct {
	Code    string
	Message string
}

func (e *ServiceError) Error() string { return e.Message }
