import CommitteePage from "../components/sections/CommitteePage";
import { ptaInfo } from "../data/schoolData";

export default function PTA() {
  return (
    <CommitteePage
      committeeKey="pta"
      seoTitle="Parent-Teacher Association"
      seoDescription="The Parent-Teacher Association of Government Higher Secondary School, Kangayampalayam — building stronger communication between families, teachers and the school."
      heroTitle={ptaInfo.title}
      heroDescription={ptaInfo.description}
      trailLabel="PTA"
    />
  );
}
