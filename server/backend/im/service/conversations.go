package service

import (
	"context"
	"time"

	"starrychat/backend/im/model"
	"starrychat/backend/im/repository"
)

func (s *Service) ListConversations(ctx context.Context, caller model.RequestContext) ([]model.Conversation, error) {
	return read(ctx, s, func(q *repository.Queries) ([]model.Conversation, error) {
		ownerID, err := callerOwner(ctx, q, caller)
		if err != nil {
			return nil, err
		}
		memberships, err := q.ListConversationMemberships(ctx, caller.ParticipantID)
		if err != nil {
			return nil, err
		}
		conversations := make([]model.Conversation, 0, len(memberships))
		for _, membership := range memberships {
			id := membership.ConversationID
			owned, err := conversationOwnedBy(ctx, q, id, ownerID)
			if err != nil {
				return nil, err
			}
			if !owned {
				continue
			}
			conversation, err := q.GetConversation(ctx, id)
			if err != nil {
				return nil, err
			}
			conversation.Hidden = membership.Hidden
			conversations = append(conversations, conversation)
		}
		return conversations, nil
	})
}

func (s *Service) CreateGroup(ctx context.Context, caller model.RequestContext, input model.CreateGroupInput) (model.Conversation, error) {
	enqueued := false
	conversation, err := write(ctx, s, func(q *repository.Queries) (model.Conversation, error) {
		human, err := requireHuman(ctx, q, caller, false)
		if err != nil {
			return model.Conversation{}, err
		}
		agentIDs := uniqueIDs(input.AgentIDs)
		for _, id := range agentIDs {
			if _, err := requireOwnedAgent(ctx, q, human.ParticipantID, id); err != nil {
				return model.Conversation{}, err
			}
		}
		now := time.Now().UnixMilli()
		conversation, err := q.InsertConversation(ctx, "group", &input.Title, now)
		if err != nil {
			return conversation, err
		}
		if err := q.InsertMember(ctx, conversation.ConversationID, human.ParticipantID, now); err != nil {
			return conversation, err
		}
		for _, id := range agentIDs {
			if err := q.InsertMember(ctx, conversation.ConversationID, id, now); err != nil {
				return conversation, err
			}
		}
		if len(agentIDs) > 0 {
			subscription := model.TriggerSubscription{TriggerSource: triggerSource(conversation), AgentIDs: agentIDs}
			if err := q.EnqueueTrigger(ctx, &conversation.ConversationID, model.TriggerSubscribe, subscription); err != nil {
				return conversation, err
			}
			enqueued = true
		}
		return conversation, nil
	})
	if err == nil && enqueued {
		s.notifyTrigger(1)
	}
	return conversation, err
}

func (s *Service) OpenDirect(ctx context.Context, caller model.RequestContext, input model.OpenDirectInput) (model.Conversation, error) {
	created := false
	conversation, err := write(ctx, s, func(q *repository.Queries) (model.Conversation, error) {
		// The human row serializes lookup+creation across processes, including when no chat exists yet.
		human, err := requireHuman(ctx, q, caller, true)
		if err != nil {
			return model.Conversation{}, err
		}
		agent, err := requireOwnedAgent(ctx, q, human.ParticipantID, input.AgentID)
		if err != nil {
			return model.Conversation{}, err
		}
		memberships, err := q.ListConversationMemberships(ctx, human.ParticipantID)
		if err != nil {
			return model.Conversation{}, err
		}
		for _, membership := range memberships {
			id := membership.ConversationID
			conversation, err := q.GetConversation(ctx, id)
			if err != nil {
				return conversation, err
			}
			if conversation.Kind != "direct" {
				continue
			}
			members, err := q.ListMemberships(ctx, id)
			if err != nil {
				return conversation, err
			}
			if len(members) != 2 {
				continue
			}
			for _, member := range members {
				if member.ParticipantID == agent.ParticipantID {
					if membership.Hidden {
						if err := q.SetMembershipHidden(ctx, id, human.ParticipantID, false); err != nil {
							return model.Conversation{}, err
						}
					}
					return conversation, nil
				}
			}
		}
		created = true
		return createDirect(ctx, q, human.ParticipantID, agent.ParticipantID, time.Now().UnixMilli())
	})
	if err == nil && created {
		s.notifyTrigger(1)
	}
	return conversation, err
}

func createDirect(ctx context.Context, q *repository.Queries, humanID, agentID string, now int64) (model.Conversation, error) {
	conversation, err := q.InsertConversation(ctx, "direct", nil, now)
	if err != nil {
		return conversation, err
	}
	for _, id := range []string{humanID, agentID} {
		if err := q.InsertMember(ctx, conversation.ConversationID, id, now); err != nil {
			return conversation, err
		}
	}
	subscription := model.TriggerSubscription{TriggerSource: triggerSource(conversation), AgentIDs: []string{agentID}}
	return conversation, q.EnqueueTrigger(ctx, &conversation.ConversationID, model.TriggerSubscribe, subscription)
}

func (s *Service) GetConversation(ctx context.Context, caller model.RequestContext, id string) (model.Conversation, error) {
	return read(ctx, s, func(q *repository.Queries) (model.Conversation, error) {
		return accessibleConversation(ctx, q, caller, id, false)
	})
}

func (s *Service) SetConversationVisibility(ctx context.Context, caller model.RequestContext, input model.SetConversationVisibilityInput) (model.Conversation, error) {
	return write(ctx, s, func(q *repository.Queries) (model.Conversation, error) {
		conversation, err := accessibleConversation(ctx, q, caller, input.ConversationID, true)
		if err != nil {
			return model.Conversation{}, err
		}
		if err := q.SetMembershipHidden(ctx, input.ConversationID, caller.ParticipantID, input.Hidden); err != nil {
			return model.Conversation{}, err
		}
		conversation.Hidden = input.Hidden
		return conversation, nil
	})
}

func (s *Service) RenameGroup(ctx context.Context, caller model.RequestContext, input model.RenameGroupInput) (model.Conversation, error) {
	return write(ctx, s, func(q *repository.Queries) (model.Conversation, error) {
		conversation, err := editableGroup(ctx, q, caller, input.ConversationID)
		if err != nil {
			return conversation, err
		}
		if err := q.SetConversationTitle(ctx, input.ConversationID, input.Title); err != nil {
			return conversation, err
		}
		conversation.Title = &input.Title
		return conversation, nil
	})
}

func (s *Service) DissolveGroup(ctx context.Context, caller model.RequestContext, id string) (model.Conversation, error) {
	conversation, err := write(ctx, s, func(q *repository.Queries) (model.Conversation, error) {
		conversation, err := accessibleConversation(ctx, q, caller, id, true)
		if err != nil {
			return conversation, err
		}
		if err := requireGroup(conversation); err != nil {
			return conversation, err
		}
		if conversation.DissolvedAt == nil {
			now := time.Now().UnixMilli()
			if err := q.SetDissolvedAt(ctx, id, now); err != nil {
				return conversation, err
			}
			conversation.DissolvedAt = &now
		}
		return conversation, q.EnqueueTrigger(ctx, &id, model.TriggerClear, triggerSource(conversation))
	})
	if err == nil {
		s.notifyTrigger(1)
	}
	return conversation, err
}
