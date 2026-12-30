const interviews = ['Customer interviews', 'https://www.producttalk.org/customer-interviews/'];
const decision = ['Decision-making roles', 'https://www.atlassian.com/team-playbook/plays/daci'];

export const launchSamples = {
  interviews: {
    title: 'Why did your customer abandon onboarding?',
    takeaway: 'Ask what happened in the five minutes after they left. The next step may reveal a constraint your product missed.',
    topic: 'product-design',
    prompt: 'How do I ask why a customer abandoned onboarding without leading them?',
    sources: [interviews, ['Continuous discovery habits', 'https://www.producttalk.org/continuous-discovery-habits/']],
  },
  discovery: {
    title: 'Who can actually approve the purchase?',
    takeaway: 'Ask how the last purchase went. Listen for the person who said yes and the person who could make the whole project wait.',
    topic: 'sales',
    prompt: 'How do I identify who can approve a purchase on my next discovery call?',
    sources: [['Preparing for a discovery call', 'https://www.gong.io/blog/discovery-call'], decision],
  },
  decisions: {
    title: 'Can you make the call before the meeting?',
    takeaway: 'Name who will gather the facts and who will decide. Ask for the one fact that could change the answer.',
    topic: 'management',
    prompt: 'How do I get a cross-functional decision made without adding another meeting?',
    sources: [decision, ['Team roles and responsibilities', 'https://www.atlassian.com/team-playbook/plays/roles-and-responsibilities']],
  },
};
