import {createRoot} from 'react-dom/client'
import {Component,StrictMode} from 'react'
import type {ReactNode} from 'react'
import './style.css'
import './lab.css'
import {App} from './App.tsx'

class Boundary extends Component<{children:ReactNode},{failed:string}> {
  state={failed:''}
  static getDerivedStateFromError(e:unknown){return {failed:e instanceof Error?e.message:String(e)}}
  render(){
    if(this.state.failed)return <div className="fallback">
      <h1>工作台未能完成渲染</h1><p>{this.state.failed}</p>
      <button className="primary" onClick={()=>location.reload()}>重新打开</button>
      <button onClick={()=>{location.href=location.origin+location.pathname+'?safe=1'}}>用初始参数打开</button>
    </div>
    return this.props.children
  }
}
createRoot(document.getElementById('root')!).render(<StrictMode><Boundary><App/></Boundary></StrictMode>)
