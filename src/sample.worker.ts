import {sample} from './engine/sampling.ts'
import {errText} from './util.ts'
self.onmessage=event=>{
  try{self.postMessage({value:sample(event.data)})}
  catch(err){self.postMessage({error:errText(err)})}
}
