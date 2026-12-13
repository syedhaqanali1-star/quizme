export type Card = { id:string; term:string; definition:string; example?:string; favorite?:boolean; known?:boolean; difficult?:boolean };
export type StudySet = { id:string; title:string; description:string; cards:Card[]; updatedAt:number; color?:string; isPublished?:boolean; ownerName?:string; publishedAt?:number };
export type User = { id:number; email:string; name:string; photoURL?:string|null };
